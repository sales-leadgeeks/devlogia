import { cronRoute } from "@/lib/api/cron";
import { applyContentEffects } from "@/lib/cms/effects";
import { publishDueContent } from "@/lib/cms/scheduled-publishing";

export const GET = cronRoute(async () => {
  const { published, failed, effects } = await publishDueContent();
  applyContentEffects(...effects);
  return { publishedCount: published, failedCount: failed };
});

export const POST = GET;
