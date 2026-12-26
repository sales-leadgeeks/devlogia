import { cronRoute } from "@/lib/api/cron";
import { runDueJobs } from "@/lib/jobs";

/** The only address a scheduler needs. Call it every five minutes. */
export const POST = cronRoute(async () => {
  const jobs = await runDueJobs();
  return { success: Object.values(jobs).every(({ status }) => status !== "failed"), jobs };
});

/** Vercel Cron can only send GET. */
export const GET = POST;
