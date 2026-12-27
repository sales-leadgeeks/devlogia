// @vitest-environment node
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { GET } from "@/app/api/og/route";
import { buildOgImageUrl } from "@/lib/og";
import { siteConfig } from "@/lib/seo";

const get = (url: string) => GET(new Request(url), { params: Promise.resolve({}) });
const post = { title: "Scaling Prisma", slug: "scaling-prisma", tags: ["Prisma", "MySQL"], publishedAt: new Date("2024-02-15T00:00:00.000Z") };

beforeEach(() => vi.stubEnv("AUTH_SECRET", "a-secret-that-is-long-enough-for-tests"));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test("draws a picture for an article, and keeps it", async () => {
  const url = buildOgImageUrl(post);
  expect(Object.fromEntries(new URL(url).searchParams)).toMatchObject({ title: "Scaling Prisma", slug: "scaling-prisma", tag: "Prisma", date: "2024-02-15" });
  const response = await get(url);
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("image/png");
  expect(response.headers.get("cache-control")).toContain("immutable");
  const bytes = (await response.arrayBuffer()).byteLength;
  expect(bytes).toBeGreaterThan(10_000);

  const started = performance.now();
  expect((await (await get(url)).arrayBuffer()).byteLength).toBe(bytes);
  expect(performance.now() - started).toBeLessThan(100);
});

test("draws no texts of strangers", async () => {
  const changed = buildOgImageUrl(post).replace("Scaling", "Selling");
  for (const url of [changed, `${siteConfig.url}/api/og?title=Anything`, `${siteConfig.url}/api/og`]) {
    const response = await get(url);
    expect(response.status, url).toBe(307);
    expect(response.headers.get("location")).toBe("/og-default.png");
  }
});

test("asks nobody else for emoji, and shows the standard picture when drawing fails", async () => {
  const fetchMock = vi.fn(async () => {
    throw new Error("No connection");
  });
  vi.stubGlobal("fetch", fetchMock);
  expect((await get(buildOgImageUrl({ title: "Ship it \u{1F680}\u{1F468}\u200D\u{1F4BB} today \u2764\uFE0F" }))).status).toBe(200);
  expect(fetchMock).not.toHaveBeenCalled();
  // Letters that the built-in font does not have are fetched.
  const other = await get(buildOgImageUrl({ title: "\u65E5\u672C\u8A9E" }));
  expect([200, 307]).toContain(other.status);
});
