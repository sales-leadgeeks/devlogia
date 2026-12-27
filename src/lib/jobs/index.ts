import { transferWaitingPayouts } from "@/lib/billing/payouts";
import { applyContentEffects } from "@/lib/cms/effects";
import { publishDueContent } from "@/lib/cms/scheduled-publishing";
import { processBulkEmails, processEmails } from "@/lib/email";
import { isBetaModuleEnabled } from "@/lib/feature-flags";
import { publishFederationIndex } from "@/lib/federation/indexer";
import { continueImports } from "@/lib/import/run";
import { cleanUp } from "@/lib/jobs/cleanup";
import { isDue, runJob, wasInterrupted, type Job, type JobOutcome } from "@/lib/jobs/runner";
import { measureOldImages } from "@/lib/media/measure";
import { advanceAnnouncements, sendDigests, syncSubscribers } from "@/lib/newsletter/sending";
import { processOutbox } from "@/lib/outbox";
import { prisma } from "@/lib/prisma";
import { updateStatistics } from "@/lib/statistics/rollup";
import { updateTopics } from "@/lib/topics";

/**
 * Everything the site does on a schedule. One scheduler calls `/api/cron/run` every five minutes,
 * and each job decides whether it is time. See docs/OPERATIONS.md.
 */
export const JOBS = {
  "publish-scheduled": {
    description: "Publishes posts and pages whose date has come",
    everyMinutes: 5,
    async run() {
      const { published, failed, effects } = await publishDueContent();
      applyContentEffects(...effects);
      return { published, failed };
    },
  },
  "process-outbox": {
    description: "Sends webhooks and emails that are due, and repeats failed ones",
    everyMinutes: 5,
    async run() {
      const [webhooks, emails] = await Promise.all([processOutbox({ batchSize: 100 }), processEmails(100)]);
      return {
        webhooks: webhooks.delivered,
        webhooksFailed: webhooks.retrying + webhooks.dead,
        emails: emails.delivered,
        emailsFailed: emails.retrying + emails.dead,
      };
    },
  },
  newsletter: {
    description: "Sends new posts and weekly digests to subscribers",
    everyMinutes: 5,
    async run() {
      const announced = await advanceAnnouncements();
      const digests = await sendDigests();
      const { delivered, retrying, dead } = await processBulkEmails();
      const synced = await syncSubscribers();
      return { announced, digests, sent: delivered, failed: retrying + dead, synced };
    },
  },
  imports: {
    description: "Goes on with imports whose page was closed, and removes unused uploads",
    everyMinutes: 5,
    async run() {
      const { effects, continued, removed } = await continueImports(20_000);
      applyContentEffects(effects);
      return { continued, removed };
    },
  },
  images: {
    description: "Measures images that were uploaded before their size was stored",
    everyMinutes: 60,
    run: () => measureOldImages(),
  },
  statistics: {
    description: "Adds up visits per day",
    everyMinutes: 30,
    run: async () => ({ days: await updateStatistics() }),
  },
  payouts: {
    description: "Transfers the shares of authors who connected their account after a sale",
    everyMinutes: 60,
    run: async () => transferWaitingPayouts(),
  },
  federation: {
    description: "Sends public articles to the federation index, when this site takes part in one",
    everyMinutes: 30,
    run: async () => ({ sent: isBetaModuleEnabled("federation") ? ((await publishFederationIndex())?.sent ?? 0) : 0 }),
  },
  topics: {
    description: "Groups published articles by what they are about, when an AI provider for embeddings is set up",
    everyMinutes: 24 * 60,
    run: () => updateTopics(),
  },
  cleanup: {
    description: "Deletes old visits, sent emails and other things that are no longer needed",
    everyMinutes: 24 * 60,
    run: () => cleanUp(),
  },
} as const satisfies Record<string, Job>;

export type JobName = keyof typeof JOBS;
export const JOB_NAMES = Object.keys(JOBS) as JobName[];
export const isJobName = (name: string): name is JobName => Object.hasOwn(JOBS, name);

/** Stops starting further jobs after this, so that the request ends within the limits of most hosts. */
const TIME_BUDGET_MS = 45_000;

/** Runs every job that is due, one after the other. The next call continues where this one stopped. */
export async function runDueJobs(): Promise<Partial<Record<JobName, JobOutcome>>> {
  const startedAt = Date.now();
  const rows = new Map((await prisma.jobRun.findMany()).map((row) => [row.name, row.startedAt]));
  // The one that waited longest goes first, so that a slow job cannot starve the others.
  const due = JOB_NAMES.filter((name) => isDue(JOBS[name], rows.get(name) ?? null)).sort(
    (a, b) => (rows.get(a)?.getTime() ?? 0) - (rows.get(b)?.getTime() ?? 0),
  );
  const outcomes: Partial<Record<JobName, JobOutcome>> = {};
  for (const name of due) {
    if (Date.now() - startedAt > TIME_BUDGET_MS) {
      break;
    }
    outcomes[name] = await runJob(name, JOBS[name], { onlyIfDue: true });
  }
  return outcomes;
}

export type JobState = {
  readonly name: JobName;
  readonly description: string;
  readonly everyMinutes: number;
  readonly startedAt: Date | null;
  readonly status: "never" | "running" | "ok" | "failed" | "late";
  readonly error: string | null;
  readonly summary: unknown;
  readonly durationMs: number | null;
  /** In a row, since it last worked. */
  readonly failures: number;
};

/** After this many missed runs a job counts as late, which usually means that nothing calls the scheduler. */
const MISSED_RUNS = 3;

export async function listJobs(now = new Date()): Promise<JobState[]> {
  const rows = new Map((await prisma.jobRun.findMany()).map((row) => [row.name, row]));
  return JOB_NAMES.map((name) => {
    const { description, everyMinutes } = JOBS[name];
    const row = rows.get(name);
    const startedAt = row?.startedAt ?? null;
    const isRunning = Boolean(row?.lockedUntil && row.lockedUntil > now);
    const isInterrupted = row !== undefined && wasInterrupted(row, now);
    const isLate = startedAt !== null && now.getTime() - startedAt.getTime() > MISSED_RUNS * everyMinutes * 60_000;
    return {
      name,
      description,
      everyMinutes,
      startedAt,
      status: !startedAt ? "never" : isRunning ? "running" : isInterrupted || row?.status === "FAILED" ? "failed" : isLate ? "late" : "ok",
      error: isInterrupted ? "It did not finish. The process ended, or something it waited for never answered." : (row?.error ?? null),
      summary: isInterrupted ? null : (row?.summary ?? null),
      durationMs: isInterrupted ? null : (row?.durationMs ?? null),
      failures: (row?.failures ?? 0) + (isInterrupted ? 1 : 0),
    };
  });
}
