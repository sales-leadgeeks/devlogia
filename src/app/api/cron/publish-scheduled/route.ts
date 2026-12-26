import { cronRoute } from "@/lib/api/cron";
import { revalidatePostPages } from "@/lib/cms/revalidate";
import { publishDueScheduledPosts } from "@/lib/cms/scheduled-publishing";

export const GET = cronRoute(async () => {
  const result = await publishDueScheduledPosts();
  revalidatePostPages(result.slugs);
  return { publishedCount: result.published };
});

export const POST = GET;
