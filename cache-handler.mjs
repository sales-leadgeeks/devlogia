import { randomUUID } from "node:crypto";

import Redis from "ioredis";
import nextCache from "next/dist/server/lib/incremental-cache/file-system-cache.js";

/**
 * Where Next.js keeps rendered pages when the site runs on a server of its own: in the memory of the
 * process, the oldest go first. On the disk every made-up address would leave files behind that nobody
 * deletes. (The switch `isrFlushToDisk` does the same, but takes the cache for pictures away as well.)
 *
 * With several processes each one has its own pages. When something changes, the others read about it
 * in Redis, so an article that was taken offline is gone everywhere. Every process writes its changes
 * to one stream and follows it. Whenever nobody can say what a process has missed, it drops its pages.
 *
 * Next.js loads this file as it is, without compiling it, so it is JavaScript and imports nothing of `src/`.
 */

const NextCache = nextCache.default ?? nextCache;
const STREAM = "devlogia:revalidate";
const isBuild = process.env.NEXT_PHASE === "phase-production-build";
const url = process.env.RATE_LIMIT_REDIS_URL || process.env.REDIS_URL || "";

/** How long Redis waits for something new before it answers. Without that answer the connection is dead. */
const BLOCK_MS = 5_000;
const NO_ANSWER_MS = BLOCK_MS + 3_000;
const RETRY_MS = 1_000;
/** A page that is rendered while a change arrives may have the old text, and counts as new when it is done. */
const RENDER_MS = 3_000;

/** @typedef {{ readonly tags: readonly string[] | null, readonly durations?: { expire?: number } }} Change `null` is everything. */

/** The clock that Next.js uses for its entries. It does not jump when somebody sets the time. */
const now = () => performance.timeOrigin + performance.now();

/**
 * One for the whole process: Next.js loads this file more than once, and `/api/health` reads it too.
 * @typedef {object} State
 * @property {boolean} isFollowing Whether changes of other processes arrive.
 * @property {boolean} hasUntold Whether there is a change that this process could not tell the others.
 * @property {number} trustedSince Pages from before are not used any more.
 * @property {((change: Change) => Promise<void>) | null} tell
 */
const shared = /** @type {Record<symbol, State | undefined>} */ (globalThis);
const KEY = Symbol.for("devlogia.page-cache");
const state = (shared[KEY] ??= { isFollowing: false, hasUntold: false, trustedSince: 0, tell: null });

/** In the form of the other log lines. @param {"info" | "warn"} level @param {string} msg @param {unknown} [error] */
const log = (level, msg, error) =>
  console.log(JSON.stringify({ level, time: new Date().toISOString(), component: "page-cache", msg, ...(error ? { reason: String(/** @type {any} */ (error)?.message ?? error) } : {}) }));

const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** @param {(change: Change) => unknown} onChange */
function connect(onChange) {
  const me = randomUUID();
  const options = { connectTimeout: 2_000, maxRetriesPerRequest: 0, enableOfflineQueue: false, retryStrategy: () => RETRY_MS };
  // The reader waits most of the time, and nothing else can use its connection meanwhile.
  const reader = new Redis(url, { ...options, commandTimeout: NO_ANSWER_MS });
  const writer = new Redis(url, { ...options, commandTimeout: 1_000 });
  // Without a listener these would end the process. What fails is noticed below.
  reader.on("error", () => {});
  writer.on("error", () => {});

  const write = (/** @type {Change} */ change) => writer.xadd(STREAM, "MAXLEN", "~", 1_000, "*", "from", me, "change", JSON.stringify(change));
  const tell = async (/** @type {Change} */ change) => {
    try {
      await write(change);
    } catch (error) {
      if (!state.hasUntold) {
        log("warn", "Other processes could not be told about a change. They will be as soon as Redis takes it", error);
      }
      state.hasUntold = true;
    }
  };

  const hear = (/** @type {Change} */ change) => {
    const apply = () => void (change.tags === null ? (state.trustedSince = now()) : onChange(change));
    apply();
    setTimeout(apply, RENDER_MS).unref();
  };

  void (async () => {
    /** The last entry that was read. Null when nobody knows what was missed. @type {string | null} */
    let last = null;
    let hasFailed = false;
    await Promise.race([new Promise((resolve) => reader.once("ready", resolve)), wait(2 * RETRY_MS)]);
    for (;;) {
      try {
        last ??= (await reader.xrevrange(STREAM, "+", "-", "COUNT", 1))[0]?.[0] ?? "0-0";
        const answer = await reader.xread("COUNT", 100, "BLOCK", state.isFollowing ? BLOCK_MS : 100, "STREAMS", STREAM, last);
        if (!state.isFollowing) {
          hear({ tags: null });
          state.isFollowing = true;
          if (hasFailed) {
            log("info", "Changes of other processes arrive again");
          }
          hasFailed = false;
        }
        for (const [id, fields] of answer?.[0]?.[1] ?? []) {
          last = id;
          if (fields[1] !== me) {
            hear(JSON.parse(fields[3]));
          }
        }
        if (state.hasUntold) {
          // Nobody remembers what it was.
          state.hasUntold = await write({ tags: null }).then(() => false, () => true);
        }
      } catch (error) {
        last = null;
        state.isFollowing = false;
        if (!hasFailed) {
          log("warn", "This process does not hear about changes of others, so its pages may be out of date", error);
        }
        hasFailed = true;
        if (reader.status === "ready" && /timed out/i.test(String(/** @type {any} */ (error)?.message))) {
          // A firewall or a failover has cut the connection without a word.
          reader.disconnect(true);
        }
        await wait(RETRY_MS);
      }
    }
  })();

  return tell;
}

export default class PageCache extends NextCache {
  /** @param {any} context Next.js makes one of these for every request. */
  constructor(context) {
    super({ ...context, flushToDisk: isBuild && context.flushToDisk });
    if (url && !isBuild) {
      state.tell ??= connect(({ tags, durations }) => void super.revalidateTag(tags, durations));
    }
  }

  /** @param {any[]} args */
  async get(...args) {
    const entry = await super.get(...args);
    return entry && (entry.lastModified ?? 0) < state.trustedSince ? null : entry;
  }

  /**
   * @param {string | string[]} tags
   * @param {{ expire?: number }} [durations]
   */
  async revalidateTag(tags, durations) {
    await super.revalidateTag(tags, durations);
    await state.tell?.({ tags: [tags].flat(), durations });
  }
}
