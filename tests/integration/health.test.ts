import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { GET as ready } from "@/app/api/ready/route";
import { JOB_NAMES } from "@/lib/jobs";
import { prisma } from "@/lib/prisma";
import { readSchemaState } from "@/lib/version";

import { createUser } from "./helpers/fixtures";
import { call } from "./helpers/request";
import { signIn } from "./helpers/session";

const storage = vi.hoisted(() => ({ status: "ok", isHanging: false }));
vi.mock("@/lib/storage", async (original) => ({
  ...(await original<typeof import("@/lib/storage")>()),
  storageHealthCheck: () => (storage.isHanging ? new Promise(() => {}) : Promise.resolve({ provider: "s3", status: storage.status })),
}));
const jobs = vi.hoisted(() => ({ list: [] as Array<{ name: string; status: string; failures: number }> }));
vi.mock("@/lib/jobs", async (original) => ({ ...(await original<typeof import("@/lib/jobs")>()), listJobs: async () => jobs.list }));

/** A new copy, because the answer is kept for a few seconds. */
async function health(headers: Record<string, string> = {}) {
  vi.resetModules();
  (await import("@/lib/redis")).resetRedisForTests();
  const { GET } = await import("@/app/api/health/route");
  return call(GET, { path: "/api/health", headers });
}

beforeEach(() => {
  Object.assign(storage, { status: "ok", isHanging: false });
  jobs.list = JOB_NAMES.map((name) => ({ name, status: "ok", failures: 0 }));
  for (const name of ["REDIS_URL", "RATE_LIMIT_REDIS_URL", "REDIS_REQUIRED", "VERCEL_ENV", "MAINTENANCE_MODE"]) {
    vi.stubEnv(name, "");
  }
  vi.stubEnv("METRICS_API_KEY", "monitor");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("/api/health", () => {
  test("tells everybody which part works, and nothing about versions or hosts", async () => {
    const { status, body } = await health();
    expect(status).toBe(200);
    expect(body).toEqual({
      status: "ok",
      checks: { database: { status: "ok" }, storage: { status: "ok" }, redis: { status: "disabled" }, jobs: { status: "ok" }, email: { status: "ok" } },
      checkedAt: expect.any(String),
    });
  });

  test("tells monitoring and the owner more", async () => {
    for (const headers of [{ Authorization: "Bearer monitor" }, { "x-metrics-key": "monitor" }] as Array<Record<string, string>>) {
      const { body } = await health(headers);
      expect(body.build).toHaveProperty("commit");
      expect(body.checks.database.details.schema.applied).toMatch(/^\d{14}_/);
      expect(body.checks.storage.details).toEqual({ provider: "s3" });
    }
    expect((await health({ Authorization: "Bearer wrong" })).body).not.toHaveProperty("build");
    signIn(await createUser("admin"));
    expect((await health()).body).not.toHaveProperty("build");
  });

  test("a part that fails degrades the site, but it still answers 200", async () => {
    storage.status = "error";
    expect(await health()).toMatchObject({ status: 200, body: { status: "degraded", checks: { storage: { status: "error" } } } });
    storage.status = "ok";
    vi.stubEnv("REDIS_REQUIRED", "true");
    expect((await health()).body).toMatchObject({ status: "degraded", checks: { redis: { status: "error" } } });
    // On Vercel, production needs Redis without being told.
    vi.stubEnv("REDIS_REQUIRED", "");
    vi.stubEnv("VERCEL_ENV", "production");
    expect((await health()).body.checks.redis.status).toBe("error");
  });

  test("jobs count as a problem when nothing starts them, when one is late, and when one keeps failing", async () => {
    jobs.list = JOB_NAMES.map((name) => ({ name, status: "never", failures: 0 }));
    expect((await health({ "x-metrics-key": "monitor" })).body).toMatchObject({ status: "degraded", checks: { jobs: { status: "error", details: { isSchedulerRunning: false } } } });
    jobs.list = JOB_NAMES.map((name) => ({ name, status: name === "cleanup" ? "late" : "ok", failures: 0 }));
    expect((await health({ "x-metrics-key": "monitor" })).body.checks.jobs.details.late).toEqual(["cleanup"]);
    jobs.list = JOB_NAMES.map((name) => ({ name, status: "failed", failures: name === "newsletter" ? 3 : 1 }));
    expect((await health({ "x-metrics-key": "monitor" })).body.checks.jobs.details.failing).toEqual(["newsletter"]);
  });

  test("without the database it answers 503 and keeps the reason to itself", async () => {
    vi.resetModules();
    const { prisma: fresh } = await import("@/lib/prisma");
    vi.spyOn(fresh, "$queryRaw").mockRejectedValue(new Error("Can't reach database server at db.internal:3306"));
    const { GET } = await import("@/app/api/health/route");
    const { status, body } = await call(GET, { path: "/api/health" });
    expect(status).toBe(503);
    expect(body.status).toBe("error");
    expect(JSON.stringify(body)).not.toContain("db.internal");
  });

  test("answers in time although a service behind it hangs", async () => {
    storage.isHanging = true;
    const started = performance.now();
    expect(await health()).toMatchObject({ status: 200, body: { status: "degraded", checks: { storage: { status: "error" }, database: { status: "ok" } } } });
    expect(performance.now() - started).toBeLessThan(4_500);
  });

  test("notices that emails do not go out", async () => {
    const { id } = await prisma.emailMessage.create({
      data: { kind: "health", recipient: "a@devlogia.test", attempts: 5, lastError: "Resend answered 401", createdAt: new Date(Date.now() - 20 * 60_000), nextAttemptAt: new Date(Date.now() + 3_600_000) },
    });
    try {
      const { body } = await health({ "x-metrics-key": "monitor" });
      expect(body).toMatchObject({ status: "degraded", checks: { email: { status: "error", details: { reason: "Resend answered 401" } } } });
    } finally {
      await prisma.emailMessage.delete({ where: { id } });
    }
  });

  test("many questions cost one check", async () => {
    vi.resetModules();
    const { prisma: fresh } = await import("@/lib/prisma");
    const query = vi.spyOn(fresh, "$queryRaw");
    const { GET } = await import("@/app/api/health/route");
    await Promise.all(Array.from({ length: 5 }, () => call(GET, { path: "/api/health" })));
    // One ping, and one look at the migrations.
    expect(query).toHaveBeenCalledTimes(2);
  });
});

describe("/api/ready", () => {
  test("sends visitors away during maintenance and without a database", async () => {
    expect(await call(ready)).toMatchObject({ status: 200, body: { status: "ok" } });
    vi.stubEnv("MAINTENANCE_MODE", "true");
    expect(await call(ready)).toMatchObject({ status: 503, body: { status: "not_ready", reason: "maintenance" } });
    vi.stubEnv("MAINTENANCE_MODE", "false");
    vi.spyOn(prisma, "$queryRaw").mockRejectedValue(new Error("no answer from db.internal"));
    expect(await call(ready)).toEqual(expect.objectContaining({ status: 503, body: { status: "not_ready", reason: "database" } }));
    vi.spyOn(prisma, "$queryRaw").mockReturnValue(new Promise(() => {}) as never);
    expect(await call(ready)).toMatchObject({ status: 503, body: { reason: "database" } });
  });

  test("a build needs its own migration. A newer database is fine", async () => {
    const newest = (await readSchemaState()).applied!;
    expect(await readSchemaState(newest)).toEqual({ applied: newest, isCurrent: true, unfinished: [] });
    expect((await readSchemaState("20250101000000_mysql_init")).isCurrent).toBe(true);
    expect((await readSchemaState("29990101000000_from_the_future")).isCurrent).toBe(false);
  });

  test("an empty database gets no visitors", async () => {
    // It answers, but it has no tables yet.
    vi.spyOn(prisma, "$queryRaw").mockRejectedValue(new Error("Table 'devlogia._prisma_migrations' doesn't exist"));
    expect(await readSchemaState("20250101000000_mysql_init")).toMatchObject({ applied: null, isCurrent: false });
    expect((await readSchemaState("unknown")).isCurrent).toBeNull();
  });
});
