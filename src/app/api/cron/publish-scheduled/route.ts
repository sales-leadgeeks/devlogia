import { cronRoute } from "@/lib/api/cron";
import { applyContentEffects } from "@/lib/cms/effects";
import { publishDueContent } from "@/lib/cms/scheduled-publishing";

/** Kept for schedulers set up before `/api/cron/run` existed. */
export const GET = cronRoute(async () => {
  const { published, failed, effects } = await publishDueContent();
  applyContentEffects(...effects);
  return { publishedCount: published, failedCount: failed };
});

export const POST = GET;
