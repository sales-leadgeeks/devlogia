import { EventEmitter } from "node:events";
import { mkdtempSync, readdirSync } from "node:fs";
import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, test, vi } from "vitest";

type Entry = [id: string, fields: string[]];

/** Redis as far as the handler uses it: one stream, and switches for what can go wrong. */
class FakeRedis extends EventEmitter {
  static entries: Entry[] = [];
  static isDown = false;
  status = "ready";
  constructor() {
    super();
    setTimeout(() => this.emit("ready"), 0);
  }
  private answer<T>(value: T) {
    return FakeRedis.isDown ? Promise.reject(new Error("Connection is closed.")) : Promise.resolve(value);
  }
  static add(fields: string[]) {
    FakeRedis.entries.push([`${FakeRedis.entries.length + 1}-0`, fields]);
  }
  async xadd(...args: string[]) {
    await this.answer(null);
    FakeRedis.add(args.slice(5));
  }
  xrevrange = () => this.answer(FakeRedis.entries.slice(-1));
  async xread(...args: Array<string | number>) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    const last = Number.parseInt(String(args.at(-1)), 10);
    const found = FakeRedis.entries.filter(([id]) => Number.parseInt(id, 10) > last);
    return this.answer(found.length > 0 ? [["devlogia:revalidate", found]] : null);
  }
  disconnect() {}
}
vi.mock("ioredis", () => ({ default: FakeRedis }));

const KEY = Symbol.for("devlogia.page-cache");
const state = () => (globalThis as unknown as Record<symbol, { isFollowing: boolean; hasUntold: boolean }>)[KEY];
const change = (from: string, value: object) => FakeRedis.add(["from", from, "change", JSON.stringify(value)]);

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
  delete (globalThis as unknown as Record<symbol, unknown>)[KEY];
  vi.spyOn(console, "log").mockImplementation(() => {});
  FakeRedis.entries = [];
  FakeRedis.isDown = false;
});

test("pages stay in memory and leave no files behind", async () => {
  const cache = await load();
  await cache.set(key, page, { isFallback: false });
  expect((await readPage(cache))?.value.html).toBe("<p>Hello</p>");
  expect(readdirSync(folder)).toEqual([]);
});

describe("with Redis", () => {
  const start = async () => {
    vi.stubEnv("REDIS_URL", "redis://localhost");
    const cache = await load();
    return cache;
  };
  const isFollowing = () => vi.waitFor(() => expect(state().isFollowing).toBe(true), { timeout: 3_000 });

  test("a change is told to the other processes and read from them", async () => {
    const cache = await start();
    await isFollowing();
    await cache.revalidateTag("content", { expire: 0 });
    expect(FakeRedis.entries.map(([, fields]) => JSON.parse(fields[3]))).toEqual([{ tags: ["content"], durations: { expire: 0 } }]);

    const { tagsManifest } = await import("next/dist/server/lib/incremental-cache/tags-manifest.external.js");
    change("another process", { tags: ["from-elsewhere"] });
    await vi.waitFor(() => expect(tagsManifest.get("from-elsewhere")).toEqual({ expired: expect.any(Number) }));
    // A page that was being rendered at that moment may have the old text, so it counts once more.
    const first = tagsManifest.get("from-elsewhere")!.expired!;
    await vi.waitFor(() => expect(tagsManifest.get("from-elsewhere")!.expired).toBeGreaterThan(first), { timeout: 4_000, interval: 200 });
  });

  test("nothing from before is used after a time without Redis, whatever was missed", async () => {
    FakeRedis.isDown = true;
    const cache = await start();
    await cache.set(key, page, { isFallback: false });
    expect(await readPage(cache)).not.toBeNull();
    await cache.revalidateTag("unheard");
    expect(state()).toMatchObject({ isFollowing: false, hasUntold: true });

    FakeRedis.isDown = false;
    await isFollowing();
    expect(await readPage(cache)).toBeNull();
    // The others have missed something as well.
    await vi.waitFor(() => expect(FakeRedis.entries.map(([, fields]) => JSON.parse(fields[3]))).toEqual([{ tags: null }]));
    await vi.waitFor(() => expect(state().hasUntold).toBe(false));
  });

  test("another process that could not tell its changes makes this one start again", async () => {
    const cache = await start();
    await isFollowing();
    await cache.set(key, page, { isFallback: false });
    change("another process", { tags: null });
    await vi.waitFor(async () => expect(await readPage(cache)).toBeNull());
  });
});
