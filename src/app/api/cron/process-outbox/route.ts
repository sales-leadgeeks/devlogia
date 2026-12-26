import { cronRoute } from "@/lib/api/cron";
import { processOutboxEvents } from "@/lib/cms/scheduled-publishing";

export const GET = cronRoute(async () => ({ count: (await processOutboxEvents({ batchSize: 100 })).count }));

export const POST = GET;
