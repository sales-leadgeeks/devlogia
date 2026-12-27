import { isEmailEnabled } from "@/lib/email/transport";
import { listJobs } from "@/lib/jobs";
import { logger } from "@/lib/logger";
import { isDatabaseEnabled, prisma } from "@/lib/prisma";
import { getRateLimitDiagnostics } from "@/lib/ratelimit";
import { getRedisUrl, initRedis, isRedisRequired } from "@/lib/redis";
import { storageHealthCheck } from "@/lib/storage";
import { buildInfo, readSchemaState } from "@/lib/version";

type Status = "ok" | "error" | "disabled";
export type Check = { readonly status: Status; readonly latencyMs?: number; readonly details?: Record<string, unknown> };

/** Monitors wait five seconds or so. What takes longer than this does not work. */
const MAX_CHECK_MS = 3_000;

function withDeadline<T>(work: Promise<T>) {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`No answer within ${MAX_CHECK_MS} ms`)), MAX_CHECK_MS);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

async function timed(work: () => Promise<Omit<Check, "latencyMs">>, name: string): Promise<Check> {
  const startedAt = performance.now();
  try {
    return { ...(await withDeadline(work())), latencyMs: Math.round(performance.now() - startedAt) };
  } catch (error) {
    logger.error({ err: error, check: name }, "A health check failed");
    return { status: "error", details: { reason: "It does not answer. The log has the error." } };
  }
}

/** After restoring a backup, this says which database the site really uses. */
const databaseName = () => {
  const url = process.env.DATABASE_URL ?? "";
  return URL.canParse(url) ? new URL(url).pathname.replace(/^\/+/, "") : null;
};

const checkDatabase = () =>
  timed(async () => {
    if (!isDatabaseEnabled) {
      return { status: "disabled" };
    }
    await prisma.$queryRaw`SELECT 1`;
    const schema = await readSchemaState();
    return { status: schema.isCurrent === false || schema.unfinished.length > 0 ? "error" : "ok", details: { name: databaseName(), schema } };
  }, "database");

const checkStorage = () =>
  timed(async () => {
    const { provider, status } = await storageHealthCheck();
    return { status, details: { provider } };
  }, "storage");

const checkRedis = () =>
  timed(async () => {
    if (!getRedisUrl()) {
      return isRedisRequired() ? { status: "error", details: { reason: "Redis is required, but REDIS_URL is not set." } } : { status: "disabled" };
    }
    const redis = await initRedis();
    const isAnswering = (await redis?.ping()) === "PONG";
    // Written by `cache-handler.mjs`. Missing where the platform keeps the pages.
    const pages = (globalThis as Record<symbol, unknown>)[Symbol.for("devlogia.page-cache")] as { isFollowing: boolean; hasUntold: boolean; tell: unknown } | undefined;
    const isInStep = !pages?.tell || (pages.isFollowing && !pages.hasUntold);
    return {
      status: isAnswering && isInStep ? "ok" : "error",
      details: {
        rateLimit: getRateLimitDiagnostics(),
        ...(isAnswering && !isInStep ? { reason: "Changes do not reach the other processes, or theirs do not arrive here. The log has the error." } : {}),
      },
    };
  }, "redis");

/** After this many failures in a row, a job does not recover by itself. */
const FAILURES_IN_A_ROW = 3;

const checkJobs = () =>
  timed(async () => {
    if (!isDatabaseEnabled) {
      return { status: "disabled" };
    }
    const jobs = await listJobs();
    const isSchedulerRunning = jobs.some(({ status }) => status !== "never" && status !== "late");
    const failing = jobs.filter(({ failures }) => failures >= FAILURES_IN_A_ROW).map(({ name }) => name);
    const late = jobs.filter(({ status }) => status === "late").map(({ name }) => name);
    return { status: isSchedulerRunning && failing.length === 0 && late.length === 0 ? "ok" : "error", details: { isSchedulerRunning, failing, late } };
  }, "jobs");

/** Refused addresses are given up at once, so an email that still fails after this time has another reason. */
const EMAIL_TROUBLE_MS = 15 * 60_000;

const checkEmail = () =>
  timed(async () => {
    if (!isDatabaseEnabled || !isEmailEnabled()) {
      return { status: "disabled" };
    }
    const stuck = await prisma.emailMessage.findFirst({
      where: { status: "PENDING", attempts: { gt: 0 }, createdAt: { lt: new Date(Date.now() - EMAIL_TROUBLE_MS) } },
      orderBy: { createdAt: "asc" },
      select: { createdAt: true, lastError: true },
    });
    return stuck ? { status: "error", details: { failingSince: stuck.createdAt.toISOString(), reason: stuck.lastError } } : { status: "ok" };
  }, "email");

export type Health = {
  /** "error" when the site cannot work, "degraded" when a part of it does not. */
  readonly status: "ok" | "degraded" | "error";
  readonly checks: Readonly<Record<"database" | "storage" | "redis" | "jobs" | "email", Check>>;
  readonly build: typeof buildInfo;
  readonly uptimeSeconds: number;
  readonly checkedAt: string;
};

async function checkHealth(): Promise<Health> {
  const [database, storage, redis, jobs, email] = await Promise.all([checkDatabase(), checkStorage(), checkRedis(), checkJobs(), checkEmail()]);
  const checks = { database, storage, redis, jobs, email };
  // Without the answer of the database nothing works. An old schema breaks only parts.
  const isDown = database.status === "error" && !database.details?.schema;
  return {
    status: isDown ? "error" : Object.values(checks).some(({ status }) => status === "error") ? "degraded" : "ok",
    checks,
    build: buildInfo,
    uptimeSeconds: Math.round(process.uptime()),
    checkedAt: new Date().toISOString(),
  };
}

/** Anybody may ask, and the checks cost requests to other services, so the answer is kept for a moment. */
const KEPT_MS = 5_000;
let recent: { readonly at: number; readonly health: Promise<Health> } | null = null;

export function readHealth(): Promise<Health> {
  if (!recent || Date.now() - recent.at > KEPT_MS) {
    recent = { at: Date.now(), health: checkHealth() };
  }
  return recent.health;
}
