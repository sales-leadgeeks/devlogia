import { afterEach, describe, expect, test, vi } from "vitest";

import { POST as runFromConsole } from "@/app/api/admin/jobs/[job]/route";
import { POST as runOne } from "@/app/api/cron/[job]/route";
import { GET as runDueGet, POST as runDue } from "@/app/api/cron/run/route";
import { readQueues } from "@/lib/admin/system";
import { JOB_NAMES, listJobs } from "@/lib/jobs";
import { isDue, runJob } from "@/lib/jobs/runner";
import { logger } from "@/lib/logger";

import { createUser, prisma, unique } from "./helpers/fixtures";
import { call } from "./helpers/request";
import { signIn } from "./helpers/session";

// Other test files use the same tables. The work itself has tests of its own.
vi.mock("@/lib/cms/scheduled-publishing", () => ({ publishDueContent: async () => ({ published: 0, failed: 0, effects: [] }) }));
vi.mock("@/lib/cms/effects", () => ({ applyContentEffects: vi.fn() }));
vi.mock("@/lib/statistics/rollup", async (original) => ({ ...(await original<typeof import("@/lib/statistics/rollup")>()), updateStatistics: async () => 0 }));
vi.mock("@/lib/topics", () => ({ updateTopics: async () => ({}) }));
vi.mock("@/lib/jobs/cleanup", () => ({ cleanUp: async () => ({}) }));
vi.mock("@/lib/import/run", async (original) => ({ ...(await original<typeof import("@/lib/import/run")>()), continueImports: async () => ({ effects: { paths: [], tags: [] }, continued: 0, removed: 0 }) }));
vi.mock("@/lib/media/measure", () => ({ measureOldImages: async () => ({ measured: 0, unreadable: 0 }) }));
vi.mock("@/lib/outbox", () => ({ processOutbox: async () => ({ events: 0, delivered: 0, retrying: 0, dead: 0 }) }));
vi.mock("@/lib/newsletter/sending", () => ({ advanceAnnouncements: async () => 0, sendDigests: async () => 0, syncSubscribers: async () => 0 }));
vi.mock("@/lib/email", async (original) => {
  const nothing = async () => ({ delivered: 0, retrying: 0, dead: 0 });
  return { ...(await original<typeof import("@/lib/email")>()), processEmails: nothing, processBulkEmails: nothing };
});

const MINUTE = 60_000;
const row = (name: string) => prisma.jobRun.findUniqueOrThrow({ where: { name } });

afterEach(() => vi.unstubAllEnvs());

describe("running a job", () => {
  test("two runners at the same time run it once", async () => {
    const run = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      return { done: 1 };
    });
    const [name, job] = [unique("job"), { description: "", everyMinutes: 5, run }];
    const outcomes = await Promise.all([runJob(name, job), runJob(name, job), runJob(name, job)]);
    expect(outcomes.map(({ status }) => status).sort()).toEqual(["ok", "skipped", "skipped"]);
    expect(run).toHaveBeenCalledOnce();
    expect(await row(name)).toMatchObject({ status: "OK", summary: { done: 1 }, lockedUntil: null, error: null });
  });

  test("a failure is recorded, counted and does not keep the lock", async () => {
    const run = vi.fn<() => Promise<Record<string, number>>>().mockRejectedValue(new Error("Database on fire"));
    const [name, job] = [unique("job"), { description: "", everyMinutes: 5, run }];
    await runJob(name, job);
    expect(await runJob(name, job)).toMatchObject({ status: "failed", error: "Database on fire" });
    expect(await row(name)).toMatchObject({ status: "FAILED", failures: 2, lockedUntil: null });
    run.mockResolvedValue({ done: 1 });
    await runJob(name, job);
    expect(await row(name)).toMatchObject({ status: "OK", failures: 0, error: null });
  });

  test("the lock of a runner that died runs out, and its late result is dropped", async () => {
    const name = unique("job");
    const job = { description: "", everyMinutes: 5, run: async () => ({}) };
    await prisma.jobRun.create({ data: { name, startedAt: new Date(), lockedUntil: new Date(Date.now() + MINUTE) } });
    expect((await runJob(name, job)).status).toBe("skipped");
    await prisma.jobRun.update({ where: { name }, data: { lockedUntil: new Date(Date.now() - 1) } });
    expect((await runJob(name, job)).status).toBe("ok");
  });

  test("a run that never finished is shown, counted and logged", async () => {
    const name = "topics";
    const before = await prisma.jobRun.findUnique({ where: { name } });
    const startedAt = new Date(Date.now() - 20 * MINUTE);
    const interrupted = { startedAt, finishedAt: new Date(startedAt.getTime() - MINUTE), lockedUntil: new Date(startedAt.getTime() + 10 * MINUTE), status: "OK", failures: 0 };
    await prisma.jobRun.upsert({ where: { name }, create: { name, ...interrupted }, update: interrupted });
    try {
      const [state] = (await listJobs()).filter((job) => job.name === name);
      expect(state).toMatchObject({ status: "failed", failures: 1, error: expect.stringContaining("did not finish"), durationMs: null });
      const error = vi.spyOn(logger, "error").mockImplementation(() => logger);
      const run = vi.fn().mockRejectedValueOnce(new Error("Again")).mockResolvedValue({});
      await runJob(name, { description: "", everyMinutes: 5, run });
      expect(error).toHaveBeenCalledWith(expect.objectContaining({ job: name, startedAt }), "The last run of this job did not finish");
      expect((await row(name)).failures).toBe(2);
      await runJob(name, { description: "", everyMinutes: 5, run });
      expect((await row(name)).failures).toBe(0);
    } finally {
      vi.restoreAllMocks();
      await prisma.jobRun.delete({ where: { name } });
      if (before) await prisma.jobRun.create({ data: before as never });
    }
  });

  test("respects the interval, with some tolerance for schedulers that are never exact", async () => {
    const job = { description: "", everyMinutes: 5, run: async () => ({}) };
    const now = new Date();
    expect(isDue(job, null, now)).toBe(true);
    expect(isDue(job, new Date(now.getTime() - 4 * MINUTE), now)).toBe(false);
    expect(isDue(job, new Date(now.getTime() - 5 * MINUTE + 20_000), now)).toBe(true);
    const name = unique("job");
    expect((await runJob(name, job, { onlyIfDue: true })).status).toBe("ok");
    expect((await runJob(name, job, { onlyIfDue: true })).status).toBe("skipped");
    expect((await runJob(name, job)).status).toBe("ok");
  });
});

describe("the addresses for schedulers", () => {
  test("answer 500 when a job failed, so that schedulers notice", async () => {
    vi.stubEnv("CRON_SECRET", "");
    const { applyContentEffects } = await import("@/lib/cms/effects");
    vi.mocked(applyContentEffects).mockImplementationOnce(() => {
      throw new Error("Broken");
    });
    await vi.waitFor(async () => {
      const { status, body } = await call(runOne, { params: { job: "publish-scheduled" } });
      expect([status, body.success, body.error]).toEqual([500, false, "Broken"]);
    });
  });

  test("need the secret, from a header", async () => {
    vi.stubEnv("CRON_SECRET", "a-secret");
    for (const handler of [runDue, runDueGet]) {
      expect((await call(handler)).status).toBe(401);
      expect((await call(handler, { path: "/api/cron/run?secret=a-secret" })).status).toBe(401);
      expect((await call(handler, { headers: { Authorization: "Bearer a-secret" } })).status).toBe(200);
    }
    expect((await call(runOne, { params: { job: "newsletter" } })).status).toBe(401);
  });

  test("run every job once, and nothing again right after that", async () => {
    vi.stubEnv("CRON_SECRET", "");
    await prisma.jobRun.deleteMany({ where: { name: { in: JOB_NAMES } } });
    const first = await call(runDue, { method: "POST" });
    expect(first.body).toMatchObject({ success: true });
    expect(Object.keys(first.body.jobs).sort()).toEqual([...JOB_NAMES].sort());
    expect((await call(runDue, { method: "POST" })).body.jobs).toEqual({});
    expect((await listJobs()).map(({ status }) => status)).toEqual(JOB_NAMES.map(() => "ok"));

    const late = new Date(Date.now() + 365 * 24 * 60 * MINUTE);
    expect((await listJobs(late)).every(({ status }) => status === "late")).toBe(true);
    expect((await call(runOne, { params: { job: "no-such-job" } })).status).toBe(404);
  });
});

test("administrators can start a job, others cannot", async () => {
  signIn(await createUser("editor"));
  expect((await call(runFromConsole, { method: "POST", params: { job: "process-outbox" } })).status).toBe(403);
  signIn(await createUser("admin"));
  expect((await call(runFromConsole, { method: "POST", params: { job: "nonsense" } })).status).toBe(400);
  await vi.waitFor(async () => {
    const { status, body } = await call(runFromConsole, { method: "POST", params: { job: "process-outbox" } });
    expect(status).toBe(200);
    expect(body.outcome.status).toBe("ok");
  });
});

test("the queues show what waits and for how long", async () => {
  const at = (minutes: number) => new Date(Date.now() - minutes * MINUTE);
  // Its next attempt is later, but somebody has waited since it was created.
  const failed = { kind: "test", recipient: "a@devlogia.test", isBulk: true, lastError: "Resend answered 503" };
  await prisma.emailMessage.createMany({
    data: [
      { ...failed, attempts: 8, createdAt: at(90), nextAttemptAt: at(-60) },
      { ...failed, attempts: 14, status: "DEAD", content: "x" },
      { ...failed, attempts: 1, status: "DEAD", content: null },
    ],
  });
  const newsletters = (await readQueues()).find(({ name }) => name === "Newsletters")!;
  expect(newsletters.waiting).toBeGreaterThanOrEqual(1);
  expect(newsletters.failing).toBeGreaterThanOrEqual(1);
  expect(newsletters.oldestMinutes).toBeGreaterThanOrEqual(89);
  expect(newsletters.dead - newsletters.repeatable).toBeGreaterThanOrEqual(1);
  expect(newsletters.lastError).toBeTruthy();
  await prisma.emailMessage.deleteMany({ where: { kind: "test" } });
});
