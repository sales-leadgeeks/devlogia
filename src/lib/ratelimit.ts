import { timingSafeEqual } from "node:crypto";

import type Redis from "ioredis";

import { logger } from "@/lib/logger";
import {
  getRedis,
  getRedisLastError,
  getRedisRetryCooldownMs,
  getRedisUrl,
  initRedis,
  isRedisAvailable,
  isRedisCircuitOpen,
  isRedisRequired,
  markRedisFailure,
  reportRedisRequiredButMissing,
} from "@/lib/redis";

const memoryBuckets = new Map<string, { tokens: number; updatedAt: number; windowMs: number }>();
const memoryDenylist = new Map<string, number>();
const memoryDenyCounts = new Map<string, { count: number; expiresAt: number }>();
/** After a day without another one, earlier blocks are forgotten, as in Redis. */
const DENY_COUNT_MS = 24 * 60 * 60_000;

const ONE_MINUTE = 60_000;
const DEFAULT_WINDOW_MS = ONE_MINUTE;
const MAX_BLOCK_MS = 60 * ONE_MINUTE;
const BASE_BLOCK_MS = 30_000;

export type RateLimitResult = {
  success: boolean;
  remaining: number;
  reset: number;
  limit: number;
  retryAfter?: number;
  blocked?: boolean;
};

export type RateLimitHeaders = {
  "X-RateLimit-Limit": string;
  "X-RateLimit-Remaining": string;
  "X-RateLimit-Reset": string;
  "Retry-After"?: string;
};

const allowlist = new Set(
  (process.env.RATE_LIMIT_ALLOWLIST ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean),
);

export type RateLimitOptions = {
  windowMs?: number;
  refillRate?: number;
  now?: number;
  bypass?: boolean;
};

function resolveNow(now?: number) {
  return typeof now === "number" ? now : Date.now();
}

const buildMemoryKey = (identifier: string, windowMs: number) => `${windowMs}:${identifier}`;

let forgottenAt = 0;

/** Once a minute, so that a process that runs for months does not remember every address it ever saw. */
function forgetOldEntries(now: number) {
  if (now - forgottenAt < ONE_MINUTE) {
    return;
  }
  forgottenAt = now;
  // After its window, a bucket is full again, which is the same as none.
  memoryBuckets.forEach(({ updatedAt, windowMs }, key) => updatedAt + windowMs < now && memoryBuckets.delete(key));
  memoryDenylist.forEach((until, key) => until < now && memoryDenylist.delete(key));
  memoryDenyCounts.forEach(({ expiresAt }, key) => expiresAt < now && memoryDenyCounts.delete(key));
}

function consumeMemoryBucket(identifier: string, limit: number, options: RateLimitOptions): RateLimitResult {
  const windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
  const now = resolveNow(options.now);
  forgetOldEntries(now);
  const refillRate = options.refillRate ?? limit / windowMs;
  const key = buildMemoryKey(identifier, windowMs);

  const bucket = memoryBuckets.get(key) ?? { tokens: limit, updatedAt: now, windowMs };
  const elapsed = now - bucket.updatedAt;
  if (elapsed > 0) {
    const refillTokens = elapsed * refillRate;
    if (refillTokens > 0) {
      bucket.tokens = Math.min(limit, bucket.tokens + refillTokens);
      bucket.updatedAt = now;
    }
  }

  if (bucket.tokens < 1) {
    const reset = bucket.updatedAt + windowMs;
    const retryAfter = Math.max(0, Math.ceil((1 - bucket.tokens) / refillRate));
    memoryBuckets.set(key, bucket);
    return {
      success: false,
      remaining: 0,
      reset,
      retryAfter,
      limit,
    };
  }

  bucket.tokens -= 1;
  memoryBuckets.set(key, bucket);

  return {
    success: true,
    remaining: Math.max(0, Math.floor(bucket.tokens)),
    reset: bucket.updatedAt + windowMs,
    limit,
  };
}

let lastRedisErrorLogAt: number | null = null;

async function ensureRedisClient(): Promise<Redis | null> {
  if (!getRedisUrl()) {
    reportRedisRequiredButMissing();
    return null;
  }
  // Circuit open: skip Redis entirely (no connect or command timeout per request).
  if (!isRedisAvailable()) {
    return null;
  }
  const existing = getRedis();
  if (existing) {
    return existing;
  }
  return initRedis();
}

function reportRedisError(error: unknown) {
  markRedisFailure(error);
  const now = Date.now();
  if (lastRedisErrorLogAt === null || now - lastRedisErrorLogAt >= getRedisRetryCooldownMs()) {
    lastRedisErrorLogAt = now;
    logger.error({ err: error }, "Rate limiter Redis error; falling back to memory");
  }
}

type RedisAttempt<T> = { ok: true; value: T } | { ok: false };

async function attemptRedis<T>(operation: () => Promise<T>): Promise<RedisAttempt<T>> {
  try {
    return { ok: true, value: await operation() };
  } catch (error) {
    reportRedisError(error);
    return { ok: false };
  }
}

async function consumeRedisBucket(
  redis: Redis,
  identifier: string,
  limit: number,
  options: RateLimitOptions,
): Promise<RateLimitResult> {
  const windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
  const now = resolveNow(options.now);
  const refillRate = options.refillRate ?? limit / windowMs;
  const key = `ratelimit:${windowMs}:${identifier}`;

  const script = `
  local key = KEYS[1]
  local capacity = tonumber(ARGV[1])
  local refill = tonumber(ARGV[2])
  local now = tonumber(ARGV[3])
  local ttl = tonumber(ARGV[4])

  local data = redis.call('HMGET', key, 'tokens', 'updated_at')
  local tokens = tonumber(data[1])
  local updated = tonumber(data[2])

  if tokens == nil or updated == nil then
    tokens = capacity
    updated = now
  else
    local elapsed = math.max(0, now - updated)
    local refillTokens = elapsed * refill
    if refillTokens > 0 then
      tokens = math.min(capacity, tokens + refillTokens)
      updated = now
    end
  end

  local allowed = 0
  if tokens >= 1 then
    tokens = tokens - 1
    allowed = 1
  end

  redis.call('HMSET', key, 'tokens', tokens, 'updated_at', updated)
  redis.call('PEXPIRE', key, ttl)

  local remaining = math.max(0, math.floor(tokens))
  local reset = updated + ttl
  local retryAfter = 0
  if allowed == 0 then
    if refill > 0 then
      retryAfter = math.ceil((1 - tokens) / refill)
    else
      retryAfter = ttl / 1000
    end
  end

  return { allowed, remaining, reset, retryAfter }
`;

  const result = (await redis.eval(script, 1, key, limit, refillRate, now, windowMs)) as [
    number,
    number,
    number,
    number,
  ];

  const [allowed, remaining, reset, retryAfterSeconds] = result;
  return {
    success: allowed === 1,
    remaining,
    reset,
    retryAfter: retryAfterSeconds,
    limit,
  };
}

type DenyStatus = { blocked: true; retryAfter: number } | { blocked: false };

async function isDenylistedInRedis(redis: Redis, identifier: string): Promise<DenyStatus> {
  const now = Date.now();
  const blockedUntil = await redis.get(`deny:${identifier}:until`);
  if (blockedUntil) {
    const until = Number(blockedUntil);
    if (Number.isFinite(until) && until > now) {
      return { blocked: true, retryAfter: Math.ceil((until - now) / 1000) };
    }
  }
  return { blocked: false };
}

function isDenylistedInMemory(identifier: string): DenyStatus {
  const now = Date.now();
  const until = memoryDenylist.get(identifier);
  if (until && until > now) {
    return { blocked: true, retryAfter: Math.ceil((until - now) / 1000) };
  }
  return { blocked: false };
}

async function registerDenylistInRedis(redis: Redis, identifier: string) {
  const now = Date.now();
  const baseKey = `deny:${identifier}`;
  const count = await redis.incr(`${baseKey}:count`);
  const duration = Math.min(MAX_BLOCK_MS, BASE_BLOCK_MS * 2 ** Math.max(0, count - 1));
  const until = now + duration;
  await redis.set(`${baseKey}:until`, String(until), "PX", duration);
  await redis.pexpire(`${baseKey}:count`, 24 * 3600 * 1000);
  return { until, duration };
}

function registerDenylistInMemory(identifier: string) {
  const now = Date.now();
  const previous = memoryDenyCounts.get(identifier);
  const currentCount = (previous && previous.expiresAt > now ? previous.count : 0) + 1;
  memoryDenyCounts.set(identifier, { count: currentCount, expiresAt: now + DENY_COUNT_MS });
  const duration = Math.min(MAX_BLOCK_MS, BASE_BLOCK_MS * 2 ** Math.max(0, currentCount - 1));
  const until = now + duration;
  memoryDenylist.set(identifier, until);
  return { until, duration };
}

export async function checkRateLimit(
  identifier: string,
  limit: number,
  windowMs = DEFAULT_WINDOW_MS,
  options: RateLimitOptions = {},
): Promise<RateLimitResult> {
  if (!Number.isFinite(limit) || limit <= 0 || options.bypass) {
    return { success: true, remaining: limit, reset: resolveNow(options.now) + windowMs, limit };
  }

  // Any Redis error fails open to the in-memory path for the rest of this call;
  // `markRedisFailure` also opens the circuit so later calls skip Redis.
  let redis = await ensureRedisClient();

  let deny: DenyStatus | null = null;
  if (redis) {
    const client = redis;
    const attempt = await attemptRedis(() => isDenylistedInRedis(client, identifier));
    if (attempt.ok) {
      deny = attempt.value;
    } else {
      redis = null;
    }
  }
  deny ??= isDenylistedInMemory(identifier);

  if (deny.blocked) {
    return {
      success: false,
      remaining: 0,
      reset: resolveNow(options.now) + windowMs,
      retryAfter: deny.retryAfter,
      blocked: true,
      limit,
    };
  }

  let result: RateLimitResult | null = null;
  if (redis) {
    const client = redis;
    const attempt = await attemptRedis(() => consumeRedisBucket(client, identifier, limit, { ...options, windowMs }));
    if (attempt.ok) {
      result = attempt.value;
    } else {
      redis = null;
    }
  }
  result ??= consumeMemoryBucket(identifier, limit, { ...options, windowMs });

  if (!result.success) {
    let abuse: { until: number; duration: number } | null = null;
    if (redis) {
      const client = redis;
      const attempt = await attemptRedis(() => registerDenylistInRedis(client, identifier));
      if (attempt.ok) {
        abuse = attempt.value;
      }
    }
    abuse ??= registerDenylistInMemory(identifier);
    result.retryAfter = Math.ceil(abuse.duration / 1000);
    result.blocked = true;
  }

  return result;
}

export function parseRateLimit(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.floor(parsed);
}

export function resetRateLimits() {
  memoryBuckets.clear();
  memoryDenylist.clear();
  memoryDenyCounts.clear();
  forgottenAt = 0;
  lastRedisErrorLogAt = null;
}

/**
 * The address of the client, as far as it can be trusted.
 *
 * Every proxy appends the address it saw to `X-Forwarded-For`, so only the last entries were written
 * by proxies we run; everything before them comes from the client and can be made up.
 * `TRUSTED_PROXY_HOPS` says how many proxies stand in front of the app: 1 by default, 2 for a CDN in
 * front of a load balancer, 0 when clients connect directly and the headers mean nothing.
 */
export function clientAddress(headers: Headers): string | null {
  const configured = Number(process.env.TRUSTED_PROXY_HOPS ?? 1);
  const hops = Number.isInteger(configured) && configured >= 0 ? configured : 1;
  if (hops === 0) {
    return null;
  }
  const forwarded = (headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  return forwarded.at(-hops) ?? forwarded[0] ?? headers.get("x-real-ip") ?? headers.get("cf-connecting-ip");
}

export function resolveRateLimitKey(request: Request, fallback = "anonymous") {
  return clientAddress(request.headers) ?? fallback;
}

function hasValidInternalSecret(request: Request) {
  const secret = process.env.INTERNAL_REQUEST_SECRET;
  const headerValue = request.headers.get("x-devlogia-internal");
  // Without a configured secret the header is ignored entirely.
  if (!secret || !headerValue) {
    return false;
  }
  const provided = Buffer.from(headerValue);
  const expected = Buffer.from(secret);
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

export function isRateLimitBypassed(request: Request) {
  if (hasValidInternalSecret(request)) {
    return true;
  }

  if (allowlist.size === 0) {
    return false;
  }

  const ip = resolveRateLimitKey(request, "");
  if (!ip) {
    return false;
  }

  return allowlist.has(ip);
}

export function buildRateLimitHeaders(result: RateLimitResult, limit: number): RateLimitHeaders {
  const headers: RateLimitHeaders = {
    "X-RateLimit-Limit": String(limit),
    "X-RateLimit-Remaining": String(Math.max(result.remaining, 0)),
    "X-RateLimit-Reset": String(result.reset),
  };

  if (!result.success && result.retryAfter !== undefined) {
    headers["Retry-After"] = String(result.retryAfter);
  }

  return headers;
}

export function getRateLimitDiagnostics() {
  const provider: "redis" | "memory" = getRedis() ? "redis" : "memory";
  const required = isRedisRequired();
  return {
    provider,
    lastError: getRedisLastError()?.message ?? null,
    required,
    configured: Boolean(getRedisUrl()),
    circuitOpen: isRedisCircuitOpen(),
    degraded: required && provider !== "redis",
  };
}
