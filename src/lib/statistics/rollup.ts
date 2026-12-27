import { prisma } from "@/lib/prisma";

const DAY_MS = 86_400_000;

/** Days are in UTC, everywhere and for everybody. */
export const startOfDay = (date: Date) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
export const addDays = (date: Date, days: number) => new Date(date.getTime() + days * DAY_MS);

/** Far enough down to have read an article. The end of the page is often a footer or comments. */
const FINISHED_AT = 90;

type Row = { readonly path: string; readonly postId: string | null; readonly views: unknown; readonly visitors: unknown; readonly finished: unknown; readonly seconds: unknown };

async function summarizeDay(day: Date) {
  const until = addDays(day, 1);
  const [pages, site, referrers] = await Promise.all([
    prisma.$queryRaw<Row[]>`
      SELECT path, MAX(postId) AS postId, COUNT(*) AS views, COUNT(DISTINCT visitor) AS visitors,
        SUM(CASE WHEN depth >= ${FINISHED_AT} THEN 1 ELSE 0 END) AS finished, SUM(seconds) AS seconds
      FROM PageView WHERE createdAt >= ${day} AND createdAt < ${until} GROUP BY path`,
    prisma.$queryRaw<Row[]>`
      SELECT '' AS path, NULL AS postId, COUNT(*) AS views, COUNT(DISTINCT visitor) AS visitors, 0 AS finished, 0 AS seconds
      FROM PageView WHERE createdAt >= ${day} AND createdAt < ${until}`,
    prisma.pageView.groupBy({ by: ["referrer"], where: { createdAt: { gte: day, lt: until }, referrer: { not: null } }, _count: { _all: true } }),
  ]);
  const stats = [...site, ...pages].map(({ path, postId, ...numbers }) => ({
    day,
    path,
    postId,
    views: Number(numbers.views),
    visitors: Number(numbers.visitors),
    // Only articles have an end that somebody reads towards.
    finished: postId ? Number(numbers.finished) : 0,
    seconds: postId ? Number(numbers.seconds) : 0,
  }));
  await prisma.$transaction([
    prisma.pageStat.deleteMany({ where: { day } }),
    prisma.pageStat.createMany({ data: stats, skipDuplicates: true }),
    prisma.referrerStat.deleteMany({ where: { day } }),
    prisma.referrerStat.createMany({
      data: referrers.map(({ referrer, _count }) => ({ day, referrer: referrer!, views: _count._all })),
      skipDuplicates: true,
    }),
  ]);
}

/**
 * Brings the numbers per day up to date: today, and every day since the last time. The numbers of a
 * day are counted from its visits, never added up, so it does not matter how often this runs.
 */
export async function updateStatistics(since?: Date) {
  // The last day is counted again: visits may have come after the last time.
  const last = since ?? (await prisma.pageStat.findFirst({ where: { path: "" }, orderBy: { day: "desc" }, select: { day: true } }))?.day;
  let from = last ? startOfDay(last) : new Date(0);
  let days = 0;
  for (;;) {
    const next = await prisma.pageView.findFirst({ where: { createdAt: { gte: from } }, orderBy: { createdAt: "asc" }, select: { createdAt: true } });
    if (!next) {
      return days;
    }
    const day = startOfDay(next.createdAt);
    await summarizeDay(day);
    days += 1;
    from = addDays(day, 1);
  }
}

const MIN_AGE_MS = 60_000;
let latest: { readonly startedAt: number; readonly done: Promise<number> } | null = null;

/**
 * For the pages that show numbers: at most a minute old, also when no job runs. Everybody who asks
 * while it runs waits for the same run, because half of the days would look like a sudden drop.
 */
export async function refreshStatistics() {
  if (!latest || Date.now() - latest.startedAt > MIN_AGE_MS) {
    latest = { startedAt: Date.now(), done: updateStatistics() };
    latest.done.catch(() => {
      latest = null;
    });
  }
  await latest.done;
}
