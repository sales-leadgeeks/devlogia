import { z } from "zod";

import { route } from "@/lib/api/handler";
import { recordRequestMetrics } from "@/lib/metrics";
import { getPersonalizedFeed } from "@/lib/personalization/feed";
import { flagSchema, idSchema } from "@/lib/validations/common";

const querySchema = z.object({
  limit: z.coerce.number().int().min(1).max(24).optional(),
  postId: idSchema.optional(),
  refresh: flagSchema,
});

export const GET = route({ access: "optional", query: querySchema }, async ({ user, query }) => {
  const startedAt = Date.now();
  const feed = await getPersonalizedFeed({
    userId: user?.id ?? null,
    limit: query.limit,
    contextPostId: query.postId,
    // Rebuilding is expensive, so anonymous visitors always get the cached feed.
    forceRefresh: Boolean(user) && query.refresh,
  });
  recordRequestMetrics({ status: 200, durationMs: Date.now() - startedAt });

  return Response.json(feed, {
    headers: {
      "X-Personalization-Segment": feed.segment ?? "unknown",
      "X-Personalization-Cache": feed.cache,
    },
  });
});
