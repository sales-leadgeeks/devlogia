import type { Metadata } from "next";

import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { PageHeader } from "@/components/admin/PageHeader";
import { RunJobButton } from "@/components/admin/RunJobButton";
import { SendAgainButton } from "@/components/admin/SendAgainButton";
import { Badge } from "@/components/ui/badge";
import { LocalTime } from "@/components/ui/local-time";
import { readQueues } from "@/lib/admin/system";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { listJobs, type JobState } from "@/lib/jobs";
import { readRequestMetrics } from "@/lib/metrics";
import { isDatabaseEnabled } from "@/lib/prisma";
import { can } from "@/lib/rbac";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = buildMetadata({ title: "System", description: "Scheduled jobs and queues." });

const STATUS = {
  never: { label: "Never ran", variant: "warning" },
  running: { label: "Running", variant: "info" },
  ok: { label: "OK", variant: "success" },
  failed: { label: "Failed", variant: "danger" },
  late: { label: "Late", variant: "warning" },
} as const satisfies Record<JobState["status"], unknown>;

const interval = (minutes: number) =>
  minutes % 1440 === 0 ? (minutes === 1440 ? "daily" : `every ${minutes / 1440} days`) : minutes % 60 === 0 ? (minutes === 60 ? "hourly" : `every ${minutes / 60} hours`) : `every ${minutes} minutes`;

const uptime = (seconds: number) =>
  seconds < 7_200 ? `${Math.round(seconds / 60)} minutes` : seconds < 172_800 ? `${Math.round(seconds / 3_600)} hours` : `${Math.round(seconds / 86_400)} days`;

const wait = (minutes: number) => (minutes < 120 ? `${minutes} min` : `${Math.round(minutes / 60)} hours`);

/** "published: 2, failed: 0" */
const describe = (summary: unknown) =>
  summary && typeof summary === "object"
    ? Object.entries(summary)
        .map(([name, value]) => `${name.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`)}: ${value}`)
        .join(", ")
    : null;

export default async function SystemPage() {
  const { user } = await requirePageAccess("system:view");
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="System unavailable" />;
  }
  const [jobs, queues] = await Promise.all([listJobs(), readQueues()]);
  const { requests, errors, latencyMs, uptimeSeconds } = readRequestMetrics();
  const isSchedulerMissing = jobs.every(({ status }) => status === "never" || status === "late");

  return (
    <div className="space-y-10">
      <PageHeader title="System">What the site does in the background, and whether it keeps up.</PageHeader>

      {isSchedulerMissing ? (
        <p role="alert" className="rounded-xl border border-amber-500/50 bg-amber-500/10 p-4 text-sm">
          Nothing starts the jobs. Set up a scheduler that calls <code>/api/cron/run</code> every five minutes, see{" "}
          <code>docs/OPERATIONS.md</code>. Until then, scheduled posts do not appear and failed emails are not repeated.
        </p>
      ) : null}

      <section aria-labelledby="jobs" className="space-y-3">
        <h2 id="jobs" className="text-base font-semibold">
          Jobs
        </h2>
        <ul className="divide-y divide-border rounded-xl border border-border">
          {jobs.map((job) => (
            <li key={job.name} className="flex flex-wrap items-center justify-between gap-3 px-4 py-4">
              <div className="min-w-0 max-w-2xl space-y-1">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {job.name} <Badge variant={STATUS[job.status].variant}>{STATUS[job.status].label}</Badge>
                </p>
                <p className="text-sm text-muted-foreground">
                  {job.description}, {interval(job.everyMinutes)}.
                </p>
                {job.startedAt ? (
                  <p className="break-words text-xs text-muted-foreground">
                    Last run <LocalTime value={job.startedAt} />
                    {job.durationMs === null ? "" : `, ${job.durationMs} ms`}
                    {job.error ? `. ${job.error}` : describe(job.summary) ? `. ${describe(job.summary)}` : ""}
                  </p>
                ) : null}
              </div>
              {can(user, "system:manage") ? <RunJobButton name={job.name} /> : null}
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="queues" className="space-y-3">
        <h2 id="queues" className="text-base font-semibold">
          Queues
        </h2>
        <ul className="grid gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2 xl:grid-cols-4">
          {queues.map((queue) => (
            <li key={queue.name} className="bg-card p-5">
              <p className="text-3xl font-semibold tabular-nums tracking-tight">{queue.waiting}</p>
              <p className="mt-1 text-sm">{queue.name} waiting</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {queue.oldestMinutes === null ? "Nothing waits" : `The oldest waits ${wait(queue.oldestMinutes)}`}
                {queue.failing > 0 ? `, ${queue.failing} failed before` : ""}
                {queue.dead > 0 ? `, ${queue.dead} given up` : ""}
              </p>
              {queue.lastError && queue.failing + queue.dead > 0 ? <p className="mt-2 text-xs wrap-anywhere text-destructive">{queue.lastError}</p> : null}
              {queue.repeatable > 0 && can(user, "system:manage") ? (
                <div className="mt-3">
                  <SendAgainButton queue={queue.name === "Newsletters" ? "newsletters" : "emails"} count={queue.repeatable} />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="answers" className="space-y-3">
        <h2 id="answers" className="text-base font-semibold">
          Requests
        </h2>
        <p className="text-sm">
          {requests.toLocaleString("en")} answered, {errors.toLocaleString("en")} with an error. Half of them within {latencyMs.p50 ?? "over 10,000"} ms, 95% within{" "}
          {latencyMs.p95 ?? "over 10,000"} ms.
        </p>
        <p className="text-sm text-muted-foreground">
          Counted by the process that shows this page, which started {uptime(uptimeSeconds)} ago. Monitoring systems read all numbers from <code>/api/metrics</code>.
        </p>
      </section>
    </div>
  );
}
