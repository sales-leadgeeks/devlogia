import { notFound } from "@/lib/api/errors";
import { cronRoute } from "@/lib/api/cron";
import { isJobName, JOBS } from "@/lib/jobs";
import { runJob } from "@/lib/jobs/runner";

/** Runs one job now, whether it is due or not. Two calls at the same time run it once. */
export const POST = cronRoute(async ({ job }) => {
  if (!job || !isJobName(job)) {
    throw notFound("There is no job with this name");
  }
  const outcome = await runJob(job, JOBS[job]);
  return { success: outcome.status !== "failed", ...outcome };
});

export const GET = POST;
