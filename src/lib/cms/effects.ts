import { revalidatePath, revalidateTag } from "next/cache";
import { after } from "next/server";

import { CONTENT_TAG } from "@/lib/cms/cache-tag";
import type { ContentEffects } from "@/lib/cms/engine";
import { logger } from "@/lib/logger";
import { processOutbox } from "@/lib/outbox";

/** Feeds do not read through the content cache, so they are named here. */
const FEED_PATHS = ["/rss.xml", "/feed.xml", "/api/rss", "/api/sitemap"];

/**
 * Refreshes what the public site has cached and delivers queued webhooks. Call it from a route
 * handler after the change is committed; it needs a request scope. Webhooks go out after the
 * response is sent, and the outbox job retries whatever fails.
 */
export function applyContentEffects(...changes: readonly ContentEffects[]) {
  const paths = new Set(changes.flatMap((change) => change.paths));
  if (paths.size > 0) {
    // Every page that lists or shows posts uses this tag. Nothing old is served in the meantime: an
    // article somebody has just taken offline must be gone.
    revalidateTag(CONTENT_TAG, { expire: 0 });
    for (const path of [...paths, ...FEED_PATHS]) {
      revalidatePath(path);
    }
  }
  if (changes.some((change) => change.hasEvents)) {
    after(async () => {
      try {
        await processOutbox();
      } catch (error) {
        logger.error({ err: error }, "Could not deliver webhooks; the outbox job will retry");
      }
    });
  }
}
