import { EventEmitter } from "node:events";
import { mkdtempSync, readdirSync } from "node:fs";
import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, expect, test, vi } from "vitest";

/** Redis as far as the handler uses it. Every connection hears what is published, its own messages too. */
class FakeRedis extends EventEmitter {
  static all: FakeRedis[] = [];
  static messages: string[] = [];
  constructor() {
    super();
    FakeRedis.all.push(this);
  }
  subscribe = async () => 1;
  publish = async (_: string, message: string) => {
    FakeRedis.messages.push(message);
    FakeRedis.all.forEach((client) => client.emit("message", "devlogia:revalidate", message));
    return 1;
  };
}
vi.mock("ioredis", () => ({ default: FakeRedis }));

const folder = mkdtempSync(path.join(tmpdir(), "devlogia-cache-"));
const context = {
  fs: { ...fs, existsSync: () => false, readFileSync: () => "" },
  flushToDisk: true,
  serverDistDir: folder,
  maxMemoryCacheSize: 10_000_000,
  revalidatedTags: [],
  _requestHeaders: {},
};
const key = "/route-cache/APP_PAGE/abc/$/blog/a";
const page = { kind: "APP_PAGE", html: "<p>Hello</p>", headers: {}, status: 200, rscData: Buffer.from("x"), postponed: undefined, segmentData: undefined };

async function load() {
  const { default: PageCache } = await import("../../cache-handler.mjs");
  return new PageCache(context) as unknown as {
    get(key: string, context: object): Promise<{ value: { html: string } } | null>;
    set(key: string, value: object, context: object): Promise<void>;
    revalidateTag(tags: string | string[], durations?: { expire?: number }): Promise<void>;
  };
}
const readPage = (cache: Awaited<ReturnType<typeof load>>) => cache.get(key, { kind: "APP_PAGE", isFallback: false });

beforeEach(() => {
  vi.resetModules();
  vi.unstubAllEnvs();
  vi.stubEnv("RATE_LIMIT_REDIS_URL", "");
  vi.stubEnv("REDIS_URL", "");
  FakeRedis.all = [];
  FakeRedis.messages = [];
});

test("pages stay in memory and leave no files behind", async () => {
  const cache = await load();
  await cache.set(key, page, { isFallback: false });
  expect((await readPage(cache))?.value.html).toBe("<p>Hello</p>");
  expect(readdirSync(folder)).toEqual([]);
  expect(FakeRedis.all).toEqual([]);
});

test("with Redis, a change is told to the other processes and heard from them", async () => {
  vi.stubEnv("REDIS_URL", "redis://localhost");
  const cache = await load();
  await cache.revalidateTag("content", { expire: 0 });
  expect(FakeRedis.messages.map((message) => JSON.parse(message))).toEqual([{ from: expect.any(String), tags: ["content"], durations: { expire: 0 } }]);

  const { tagsManifest } = await import("next/dist/server/lib/incremental-cache/tags-manifest.external.js");
  expect(tagsManifest.get("from-elsewhere")).toBeUndefined();
  await FakeRedis.all[0].publish("", JSON.stringify({ from: "another process", tags: ["from-elsewhere"] }));
  expect(tagsManifest.get("from-elsewhere")).toEqual({ expired: expect.any(Number) });
});

test("after a lost connection, pages from before are not trusted", async () => {
  vi.stubEnv("REDIS_URL", "redis://localhost");
  const cache = await load();
  const [listener] = FakeRedis.all;
  listener.emit("ready");
  await cache.set(key, page, { isFallback: false });
  await new Promise((resolve) => setTimeout(resolve, 5));
  expect(await readPage(cache)).not.toBeNull();
  listener.emit("ready");
  expect(await readPage(cache)).toBeNull();
  await cache.set(key, page, { isFallback: false });
  expect(await readPage(cache)).not.toBeNull();
});
