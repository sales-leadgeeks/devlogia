import { z } from "zod";

import { route } from "@/lib/api/handler";
import { getRecommendations } from "@/lib/recommendations";
import { idSchema } from "@/lib/validations/common";

const querySchema = z.object({
  postId: idSchema.optional(),
  query: z.string().trim().max(300).optional(),
  limit: z.coerce.number().int().min(1).max(20).optional(),
  preference: z
    .union([z.string().max(100), z.array(z.string().max(100)).max(20)])
    .optional()
    .transform((value) => (value === undefined ? undefined : [value].flat())),
});

export const GET = route({ access: "post:create", query: querySchema }, async ({ query }) => {
  const result = await getRecommendations({
    postId: query.postId ?? null,
    query: query.query ?? null,
    limit: query.limit,
    userPreferences: query.preference,
  });

  return Response.json(result, {
    headers: {
      "X-Recommendation-Latency": String(result.latencyMs),
      "X-Recommendation-Fallback": result.fallback ? "1" : "0",
    },
  });
});
