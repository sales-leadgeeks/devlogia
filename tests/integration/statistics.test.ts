import { beforeEach, describe, expect, test } from "vitest";

import { GET as exportCsv } from "@/app/api/admin/analytics/export/route";
import { DELETE as deleteFeedback } from "@/app/api/admin/feedback/[id]/route";
import { GET as analytics } from "@/app/api/analytics/route";
import { POST as sendFeedback } from "@/app/api/posts/[id]/feedback/route";
import { POST as visits } from "@/app/api/visits/route";
import { listFeedback } from "@/lib/admin/feedback";
import { postReport, siteReport } from "@/lib/statistics/report";
import { updateStatistics } from "@/lib/statistics/rollup";
import { visitorCode } from "@/lib/statistics/visits";

import { createPost, createUser, prisma, unique } from "./helpers/fixtures";
import { call } from "./helpers/request";
import { signIn, signOut } from "./helpers/session";

const DAY = 86_400_000;
const browser = (agent = "Firefox") => ({ "user-agent": `Mozilla/5.0 ${agent}` });
const published = async (data = {}) => createPost(await createUser("writer"), { status: "PUBLISHED", publishedAt: new Date(Date.now() - DAY), ...data });

const view = async (path: string, { agent = "Firefox", referrer = null as string | null, headers = {} } = {}) => {
  const id = crypto.randomUUID();
  const { status } = await call(visits, { body: { type: "view", id, path, referrer }, headers: { ...browser(agent), ...headers } });
  expect(status).toBe(204);
  return id;
};
const leave = (id: string, depth: number, seconds: number) => call(visits, { body: { type: "leave", id, depth, seconds } });

describe("counting visits", () => {
  test("stores the page, the site somebody came from and how far they got, and nothing about them", async () => {
    const post = await published();
    const id = await view(`/id/blog/${post.slug}`, { referrer: "https://www.google.com/search?q=private" });
    await leave(id, 40, 20);
    await leave(id, 95, 70);
    await leave(id, 10, 5);
    const row = await prisma.pageView.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ path: `/blog/${post.slug}`, postId: post.id, referrer: "google.com", depth: 95, seconds: 70 });
    expect(JSON.stringify(row)).not.toMatch(/private|Firefox|127\.0|unknown/);
  });

  test("ignores staff, programs and addresses without a page", async () => {
    const [post, draft] = [await published(), await createPost(await createUser("writer"))];
    await view(`/blog/${post.slug}`, { agent: "Googlebot" });
    await view(`/blog/${post.slug}`, { headers: { cookie: "next-auth.session-token=x" } });
    await view(`/blog/${draft.slug}`);
    const nonsense = `/${unique("nonsense")}`;
    await view(nonsense);
    expect(await prisma.pageView.count({ where: { OR: [{ postId: { in: [post.id, draft.id] } }, { path: nonsense }] } })).toBe(0);
    expect((await call(visits, { body: { type: "view", id: "x", path: "/" } })).status).toBe(400);
    expect((await call(visits, { body: { type: "leave", id: crypto.randomUUID(), depth: 900, seconds: 1 } })).status).toBe(400);
  });

  test("the same report twice is one visit", async () => {
    const post = await published();
    const id = crypto.randomUUID();
    const body = { type: "view", id, path: `/blog/${post.slug}` };
    await Promise.all([call(visits, { body, headers: browser() }), call(visits, { body, headers: browser() })]);
    expect(await prisma.pageView.count({ where: { postId: post.id } })).toBe(1);
  });

  test("the code of a visitor is the same all day, and another one tomorrow", async () => {
    const request = (agent: string) => new Request("https://devlogia.test", { headers: browser(agent) });
    const now = new Date();
    expect(await visitorCode(request("A"), now)).toBe(await visitorCode(request("A"), now));
    expect(await visitorCode(request("A"), now)).not.toBe(await visitorCode(request("B"), now));
    const tomorrow = new Date(now.getTime() + DAY);
    const next = await visitorCode(request("A"), tomorrow);
    expect(next).not.toBe(await visitorCode(request("A"), new Date(now.getTime() + 2 * DAY)));
    // The secret of a day that has passed does not exist any more.
    const stored = await prisma.siteSetting.findUniqueOrThrow({ where: { key: "visitor-secret" } });
    expect((stored.value as { day: string }).day).not.toBe(now.toISOString().slice(0, 10));
  });
});

describe("reports", () => {
  /** Visits in the far past, so that other test files do not change the numbers. */
  const at = new Date("2001-03-10T12:00:00Z");
  const seed = async (postId: string | null, path: string, days: number, visitor: string, extra = {}) =>
    prisma.pageView.create({ data: { id: crypto.randomUUID(), path, postId, visitor, createdAt: new Date(at.getTime() - days * DAY), ...extra } });

  beforeEach(async () => {
    const range = { gte: new Date("2001-01-01"), lt: new Date("2001-04-01") };
    await prisma.pageView.deleteMany({ where: { createdAt: range } });
    await prisma.pageStat.deleteMany({ where: { day: range } });
    await prisma.referrerStat.deleteMany({ where: { day: range } });
  });

  test("count views, visitors, reading and referrers, and keep the numbers when single visits are gone", async () => {
    const post = await published({ title: "Popular" });
    await seed(post.id, `/blog/${post.slug}`, 0, "a", { depth: 100, seconds: 100, referrer: "google.com" });
    await seed(post.id, `/blog/${post.slug}`, 0, "a", { depth: 50, seconds: 20 });
    await seed(post.id, `/blog/${post.slug}`, 1, "a", { depth: 10, seconds: 0, referrer: "google.com" });
    await seed(null, "/", 0, "b", { depth: 100, seconds: 500 });
    await seed(null, "/", 9, "c");
    await updateStatistics(new Date("2001-01-01"));

    const report = await siteReport(7, at);
    expect(report.totals).toEqual({ views: 4, visitors: 3, articleViews: 3, finishedRate: 1 / 3, averageSeconds: 40 });
    expect(report.previous.views).toBe(1);
    expect(report.byDay).toHaveLength(7);
    expect(report.byDay.slice(-3)).toEqual([
      { day: "2001-03-08", views: 0, visitors: 0 },
      { day: "2001-03-09", views: 1, visitors: 1 },
      { day: "2001-03-10", views: 3, visitors: 2 },
    ]);
    expect(report.pages.map(({ title, path, views }) => [title ?? path, views])).toEqual([["Popular", 3], ["/", 1]]);
    expect(report.referrers).toEqual([{ referrer: "google.com", views: 2 }]);

    const single = await postReport(post.id, 7, at);
    expect(single.depth.map(({ share }) => Math.round(share * 3))).toEqual([2, 2, 1, 1]);
    expect(single).toMatchObject({ allViews: 3, referrers: [{ referrer: "google.com", views: 2 }] });

    await prisma.pageView.deleteMany({ where: { createdAt: { lt: new Date("2001-03-10") } } });
    expect((await siteReport(7, at)).totals.views).toBe(4);
  });

  test("the last day is counted again, so visits that came later are not lost", async () => {
    await seed(null, "/", 0, "a");
    await updateStatistics(at);
    await seed(null, "/", 0, "b");
    await updateStatistics(at);
    expect(await prisma.pageStat.findUnique({ where: { day_path: { day: new Date("2001-03-10"), path: "" } } })).toMatchObject({ views: 2, visitors: 2 });
  });
});

test("numbers are for those who may see them", async () => {
  for (const [role, status] of [["viewer", 200], ["editor", 200], ["admin", 200], ["writer", 403]] as const) {
    signIn(await createUser(role));
    expect((await call(analytics, { path: "/api/analytics?days=7" })).status).toBe(status);
    expect((await call(exportCsv)).status).toBe(status);
  }
  signOut();
  expect((await call(analytics)).status).toBe(401);
  signIn(await createUser("viewer"));
  const file = await call(exportCsv, { path: "/api?kind=days&days=7" });
  expect(file.body.split("\r\n")).toHaveLength(9);
  expect(file.headers.get("content-disposition")).toContain("days-last-7-days.csv");
});

test("a note from a reader reaches the author and nobody else", async () => {
  const writer = await createUser("writer");
  const post = await createPost(writer, { status: "PUBLISHED", publishedAt: new Date(Date.now() - DAY) });
  const send = (id: string, message: string) => call(sendFeedback, { params: { id }, body: { message, locale: "id" } });
  expect((await send(post.id, "Please explain the second part.")).status).toBe(201);
  expect((await send(post.id, "short")).status).toBe(400);
  expect((await send("nope", "Please explain the second part.")).status).toBe(404);

  const { feedback } = await listFeedback({ authorId: writer.id, limit: 10 });
  expect(feedback).toMatchObject([{ message: "Please explain the second part.", post: { id: post.id } }]);
  const other = await createUser("writer");
  expect((await listFeedback({ authorId: other.id, limit: 10 })).feedback).toEqual([]);
  signIn(other);
  expect((await call(deleteFeedback, { method: "DELETE", params: { id: feedback[0].id } })).status).toBe(403);
  signIn(writer);
  expect((await call(deleteFeedback, { method: "DELETE", params: { id: feedback[0].id } })).status).toBe(200);
  expect((await call(deleteFeedback, { method: "DELETE", params: { id: feedback[0].id } })).status).toBe(404);
});
