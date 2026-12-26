import { z } from "zod";

import { notFound } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { recordRequestMetrics } from "@/lib/metrics";
import { getPostSummary } from "@/lib/personalization/summary";
import { flagSchema } from "@/lib/validations/common";

export const GET = route(
  {
    access: "optional",
    params: z.object({ slug: z.string().min(1).max(191) }),
    query: z.object({ refresh: flagSchema }),
  },
  async ({ user, params: { slug }, query }) => {
    const startedAt = Date.now();
    // Regenerating can call the AI provider, so it is not available to anonymous visitors.
    const summary = await getPostSummary(slug, { userId: user?.id ?? null, force: Boolean(user) && query.refresh });
    recordRequestMetrics({ status: summary ? 200 : 404, durationMs: Date.now() - startedAt });
    if (!summary) {
      throw notFound();
    }

    return Response.json(summary, {
      headers: { "X-Summary-Model": summary.model, "X-Summary-Cached": summary.cached ? "1" : "0" },
    });
  },
);
