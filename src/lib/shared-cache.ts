import { logger } from "@/lib/logger";
import { initRedis } from "@/lib/redis";

type Entry = { readonly value: string; readonly expiresAt: number };

/** Used without Redis. Then every process has its own, which is right for one process only. */
const memory = new Map<string, Entry>();
const MAX_ENTRIES = 1_000;

function readMemory(key: string) {
  const entry = memory.get(key);
  if (entry && entry.expiresAt > Date.now()) {
    return entry.value;
  }
  memory.delete(key);
  return null;
}

function writeMemory(key: string, value: string, seconds: number) {
  if (memory.size >= MAX_ENTRIES) {
    // The oldest entry comes first in a Map.
    memory.delete(memory.keys().next().value!);
  }
  memory.set(key, { value, expiresAt: Date.now() + seconds * 1_000 });
}

/** A value that several processes share for a short time. A cache that fails is a miss, never an error. */
export async function readShared<T>(key: string): Promise<T | null> {
  try {
    const redis = await initRedis();
    const value = redis ? await redis.get(key) : readMemory(key);
    return value === null ? null : (JSON.parse(value) as T);
  } catch (error) {
    logger.warn({ err: error, key }, "Could not read a shared value");
    return null;
  }
}

export async function writeShared(key: string, value: unknown, seconds: number) {
  const text = JSON.stringify(value);
  try {
    const redis = await initRedis();
    if (redis) {
      await redis.set(key, text, "EX", seconds);
    } else {
      writeMemory(key, text, seconds);
    }
  } catch (error) {
    logger.warn({ err: error, key }, "Could not store a shared value");
  }
}
