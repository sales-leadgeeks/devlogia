import { cronRoute } from "@/lib/api/cron";
import { processEmails } from "@/lib/email";
import { processOutbox } from "@/lib/outbox";

/** Sends webhooks and emails that are due, including those whose first attempt failed. */
export const GET = cronRoute(async () => {
  const [webhooks, emails] = await Promise.all([processOutbox({ batchSize: 100 }), processEmails(100)]);
  return { count: webhooks.delivered + emails.delivered, webhooks, emails };
});

export const POST = GET;
