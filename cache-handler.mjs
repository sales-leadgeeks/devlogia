import { randomUUID } from "node:crypto";

import Redis from "ioredis";
import nextCache from "next/dist/server/lib/incremental-cache/file-system-cache.js";

/**
 * Where Next.js keeps rendered pages when the site runs on a server of its own: in the memory of the
 * process, the oldest go first. On the disk every made-up address would leave files behind that nobody
 * deletes. (The switch `isrFlushToDisk` does the same, but takes the cache for pictures away as well.)
 *
 * With several processes each one has its own pages. When something changes, the others hear about it
 * through Redis, so an article that was taken offline is gone everywhere.
 *
 * Next.js loads this file as it is, without compiling it, so it is JavaScript and imports nothing of `src/`.
 */

const NextCache = nextCache.default ?? nextCache;
const CHANNEL = "devlogia:revalidate";
const isBuild = process.env.NEXT_PHASE === "phase-production-build";
const url = process.env.RATE_LIMIT_REDIS_URL || process.env.REDIS_URL || "";

/** Pages from before may be out of date: while the connection was gone, changes went by unheard. */
let trustedSince = 0;

/** @typedef {{ readonly tags: string[], readonly durations?: { expire?: number } }} Change */

/** @param {(change: Change) => void} onChange */
function connect(onChange) {
  const id = randomUUID();
  const options = { lazyConnect: false, maxRetriesPerRequest: 1, connectTimeout: 2_000, retryStrategy: (/** @type {number} */ times) => Math.min(times * 500, 10_000) };
  const [listener, sender] = [new Redis(url, options), new Redis(url, { ...options, enableOfflineQueue: false, commandTimeout: 1_000 })];
  let wasReady = false;
  listener.on("ready", () => {
    if (wasReady) {
      trustedSince = Date.now();
    }
    wasReady = true;
  });
  // The rest of the app reports problems with Redis. Here they only mean that nobody is told.
  listener.on("error", () => {});
  sender.on("error", () => {});
  listener.subscribe(CHANNEL).catch(() => {});
  listener.on("message", (_, message) => {
    const { from, ...change } = JSON.parse(message);
    if (from !== id) {
      onChange(change);
    }
  });
  return (/** @type {Change} */ change) => sender.publish(CHANNEL, JSON.stringify({ from: id, ...change })).catch(() => {});
}

/** @type {ReturnType<typeof connect> | null} */
let tellOthers = null;

export default class PageCache extends NextCache {
  /** @param {any} context Next.js makes one of these for every request. */
  constructor(context) {
    super({ ...context, flushToDisk: isBuild && context.flushToDisk });
    if (url && !isBuild) {
      tellOthers ??= connect(({ tags, durations }) => void super.revalidateTag(tags, durations));
    }
  }

  /** @param {any[]} args */
  async get(...args) {
    const entry = await super.get(...args);
    return entry && (entry.lastModified ?? 0) < trustedSince ? null : entry;
  }

  /**
   * @param {string | string[]} tags
   * @param {{ expire?: number }} [durations]
   */
  async revalidateTag(tags, durations) {
    await super.revalidateTag(tags, durations);
    await tellOthers?.({ tags: [tags].flat(), durations });
  }
}
