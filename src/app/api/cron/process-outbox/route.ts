import { cronRoute } from "@/lib/api/cron";
import { processOutbox } from "@/lib/outbox";

export const GET = cronRoute(async () => {
  const summary = await processOutbox({ batchSize: 100 });
  return { count: summary.delivered, ...summary };
});

export const POST = GET;
