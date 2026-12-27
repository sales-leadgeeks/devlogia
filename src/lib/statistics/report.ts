import { prisma } from "@/lib/prisma";
import { addDays, refreshStatistics, startOfDay } from "@/lib/statistics/rollup";

export const RANGES = [7, 30, 90, 365] as const;
export type Range = (typeof RANGES)[number];

export type Totals = {
  readonly views: number;
  /** Different people per day, added up over the days. */
  readonly visitors: number;
  readonly articleViews: number;
  /** The part of all visits to articles that reached the end, from 0 to 1. Null without visits. */
  readonly finishedRate: number | null;
  readonly averageSeconds: number | null;
};

export type DayPoint = { readonly day: string; readonly views: number; readonly visitors: number };
export type PageRow = Totals & { readonly path: string; readonly postId: string | null; readonly title: string | null };
export type ReferrerRow = { readonly referrer: string; readonly views: number };

type Sums = { readonly views: number | null; readonly visitors: number | null; readonly finished: number | null; readonly seconds: number | null };

function toTotals({ views, visitors }: Sums, articles: Sums): Totals {
  const articleViews = articles.views ?? 0;
  return {
    views: views ?? 0,
    visitors: visitors ?? 0,
    articleViews,
    finishedRate: articleViews > 0 ? (articles.finished ?? 0) / articleViews : null,
    averageSeconds: articleViews > 0 ? (articles.seconds ?? 0) / articleViews : null,
  };
}

const sum = { views: true, visitors: true, finished: true, seconds: true } as const;

async function loadTotals(from: Date, until: Date): Promise<Totals> {
  const day = { gte: from, lt: until };
  const [site, articles] = await Promise.all([
    prisma.pageStat.aggregate({ where: { day, path: "" }, _sum: sum }),
    prisma.pageStat.aggregate({ where: { day, postId: { not: null } }, _sum: sum }),
  ]);
  return toTotals(site._sum, articles._sum);
}

/** Every day of the range, also those without a visit: a gap in a line would hide them. */
function fillDays(from: Date, until: Date, rows: ReadonlyArray<{ day: Date; views: number; visitors: number }>): DayPoint[] {
  const known = new Map(rows.map((row) => [row.day.toISOString().slice(0, 10), row]));
  const points: DayPoint[] = [];
  for (let date = from; date < until; date = addDays(date, 1)) {
    const day = date.toISOString().slice(0, 10);
    points.push({ day, views: known.get(day)?.views ?? 0, visitors: known.get(day)?.visitors ?? 0 });
  }
  return points;
}

function rangeOf(days: number, now: Date) {
  const until = addDays(startOfDay(now), 1);
  return { from: addDays(until, -days), until };
}

export async function listPages(from: Date, until: Date, limit: number): Promise<PageRow[]> {
  const groups = await prisma.pageStat.groupBy({
    by: ["path"],
    where: { day: { gte: from, lt: until }, path: { not: "" } },
    _sum: sum,
    _max: { postId: true },
    orderBy: [{ _sum: { views: "desc" } }, { path: "asc" }],
    take: limit,
  });
  const ids = groups.flatMap(({ _max }) => _max.postId ?? []);
  const titles = new Map((await prisma.post.findMany({ where: { id: { in: ids } }, select: { id: true, title: true } })).map((post) => [post.id, post.title]));
  return groups.map(({ path, _sum, _max: { postId } }) => ({
    path,
    postId: postId && titles.has(postId) ? postId : null,
    title: (postId && titles.get(postId)) || null,
    ...toTotals(_sum, postId ? _sum : { views: 0, visitors: 0, finished: 0, seconds: 0 }),
  }));
}

export async function listReferrers(from: Date, until: Date, limit: number): Promise<ReferrerRow[]> {
  const groups = await prisma.referrerStat.groupBy({
    by: ["referrer"],
    where: { day: { gte: from, lt: until } },
    _sum: { views: true },
    orderBy: [{ _sum: { views: "desc" } }, { referrer: "asc" }],
    take: limit,
  });
  return groups.map(({ referrer, _sum }) => ({ referrer, views: _sum.views ?? 0 }));
}

export type SiteReport = {
  readonly days: number;
  readonly totals: Totals;
  /** The same number of days before. */
  readonly previous: Totals;
  /** False while the statistics are younger than two ranges: then there is nothing to compare with. */
  readonly hasPrevious: boolean;
  readonly byDay: readonly DayPoint[];
  readonly pages: readonly PageRow[];
  readonly referrers: readonly ReferrerRow[];
};

const LIST_LENGTH = 10;

export async function siteReport(days: number, now = new Date()): Promise<SiteReport> {
  await refreshStatistics();
  const { from, until } = rangeOf(days, now);
  const before = addDays(from, -days);
  const [totals, previous, first, rows, pages, referrers] = await Promise.all([
    loadTotals(from, until),
    loadTotals(before, from),
    prisma.pageStat.findFirst({ where: { path: "" }, orderBy: { day: "asc" }, select: { day: true } }),
    prisma.pageStat.findMany({ where: { day: { gte: from, lt: until }, path: "" }, select: { day: true, views: true, visitors: true } }),
    listPages(from, until, LIST_LENGTH),
    listReferrers(from, until, LIST_LENGTH),
  ]);
  return { days, totals, previous, hasPrevious: first !== null && first.day <= before, byDay: fillDays(from, until, rows), pages, referrers };
}

export type PostReport = Pick<SiteReport, "days" | "totals" | "byDay" | "referrers"> & {
  /** How many visits got at least this far, from 0 to 1. */
  readonly depth: ReadonlyArray<{ readonly percent: number; readonly share: number }>;
  readonly allViews: number;
};

const DEPTHS = [25, 50, 75, 90] as const;

export async function postReport(postId: string, days: number, now = new Date()): Promise<PostReport> {
  await refreshStatistics();
  const { from, until } = rangeOf(days, now);
  const visits = { postId, createdAt: { gte: from, lt: until } };
  const [rows, all, total, reached, referrers] = await Promise.all([
    prisma.pageStat.groupBy({ by: ["day"], where: { postId, day: { gte: from, lt: until } }, _sum: sum }),
    prisma.pageStat.aggregate({ where: { postId }, _sum: { views: true } }),
    // Single visits are deleted after a while, so these two can cover less than the range.
    prisma.pageView.count({ where: visits }),
    Promise.all(DEPTHS.map((percent) => prisma.pageView.count({ where: { ...visits, depth: { gte: percent } } }))),
    prisma.pageView.groupBy({
      by: ["referrer"],
      where: { ...visits, referrer: { not: null } },
      _count: { _all: true },
      orderBy: [{ _count: { referrer: "desc" } }, { referrer: "asc" }],
      take: LIST_LENGTH,
    }),
  ]);
  const add = (key: keyof Sums) => rows.reduce((result, { _sum }) => result + (_sum[key] ?? 0), 0);
  const sums = { views: add("views"), visitors: add("visitors"), finished: add("finished"), seconds: add("seconds") };
  return {
    days,
    totals: toTotals(sums, sums),
    byDay: fillDays(from, until, rows.map(({ day, _sum }) => ({ day, views: _sum.views ?? 0, visitors: _sum.visitors ?? 0 }))),
    depth: DEPTHS.map((percent, index) => ({ percent, share: total > 0 ? reached[index] / total : 0 })),
    referrers: referrers.map(({ referrer, _count }) => ({ referrer: referrer!, views: _count._all })),
    allViews: all._sum.views ?? 0,
  };
}

/** Everything in the range as rows for a CSV file. */
export async function* exportRows(kind: "days" | "pages" | "referrers", days: number, now = new Date()) {
  await refreshStatistics();
  const { from, until } = rangeOf(days, now);
  if (kind === "days") {
    yield ["day", "views", "visitors"];
    const rows = await prisma.pageStat.findMany({ where: { day: { gte: from, lt: until }, path: "" }, select: { day: true, views: true, visitors: true } });
    yield* fillDays(from, until, rows).map((row) => [row.day, row.views, row.visitors]);
  } else if (kind === "pages") {
    yield ["path", "title", "views", "visitors", "read to the end (%)", "average time (seconds)"];
    for (const row of await listPages(from, until, 10_000)) {
      const { finishedRate, averageSeconds } = row;
      yield [
        row.path,
        row.title,
        row.views,
        row.visitors,
        finishedRate === null ? null : Math.round(finishedRate * 1000) / 10,
        averageSeconds === null ? null : Math.round(averageSeconds),
      ];
    }
  } else {
    yield ["referrer", "views"];
    yield* (await listReferrers(from, until, 10_000)).map((row) => [row.referrer, row.views]);
  }
}
