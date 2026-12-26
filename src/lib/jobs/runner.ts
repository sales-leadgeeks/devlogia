import { Prisma } from "@prisma/client";

import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

export type JobSummary = Record<string, number | string | boolean | null>;

export type Job = {
  /** One sentence for the overview in the console. */
  readonly description: string;
  readonly everyMinutes: number;
  /** Has to be safe to repeat: a runner can die at any point, and the next one starts over. */
  run(): Promise<JobSummary>;
};

export type JobOutcome =
  | { readonly status: "ok"; readonly summary: JobSummary; readonly durationMs: number }
  | { readonly status: "failed"; readonly error: string; readonly durationMs: number }
  /** Somebody else is running it right now, or it is not due yet. */
  | { readonly status: "skipped" };

/** Longer than any job may take. After that the lock of a runner that died no longer counts. */
const LOCK_MS = 10 * 60_000;
/** Schedulers are never exactly on time. Without this, a job due every five minutes runs every ten. */
const TOLERANCE_MS = 45_000;

export const isDue = (job: Pick<Job, "everyMinutes">, startedAt: Date | null, now = new Date()) =>
  !startedAt || now.getTime() - startedAt.getTime() >= job.everyMinutes * 60_000 - TOLERANCE_MS;

/** Runs a job unless it runs already. `onlyIfDue` also respects its interval. */
export async function runJob(name: string, job: Job, { onlyIfDue = false } = {}): Promise<JobOutcome> {
  const now = new Date();
  if (!(await prisma.jobRun.findUnique({ where: { name }, select: { name: true } }))) {
    // Another runner may create the row in this moment. Then it exists, which is all that matters.
    await prisma.jobRun.create({ data: { name } }).catch((error: unknown) => {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) {
        throw error;
      }
    });
  }
  const claimed = await prisma.jobRun.updateMany({
    where: {
      name,
      AND: [
        { OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] },
        onlyIfDue
          ? { OR: [{ startedAt: null }, { startedAt: { lte: new Date(now.getTime() - job.everyMinutes * 60_000 + TOLERANCE_MS) } }] }
          : {},
      ],
    },
    data: { startedAt: now, lockedUntil: new Date(now.getTime() + LOCK_MS) },
  });
  if (claimed.count === 0) {
    return { status: "skipped" };
  }

  // Only the runner that holds the lock writes the result.
  const finish = (data: Prisma.JobRunUpdateManyMutationInput) =>
    prisma.jobRun.updateMany({ where: { name, startedAt: now }, data: { ...data, finishedAt: new Date(), lockedUntil: null } });

  try {
    const summary = await job.run();
    const durationMs = Date.now() - now.getTime();
    await finish({ status: "OK", error: null, failures: 0, summary, durationMs });
    logger.info({ job: name, durationMs, ...summary }, "Job finished");
    return { status: "ok", summary, durationMs };
  } catch (error) {
    const durationMs = Date.now() - now.getTime();
    logger.error({ err: error, job: name, durationMs }, "Job failed");
    // The log has the details. This text is shown in the console.
    const message = (error instanceof Error ? error.message : "Unknown error").slice(0, 500);
    await finish({ status: "FAILED", error: message, failures: { increment: 1 }, durationMs });
    return { status: "failed", error: message, durationMs };
  }
}
