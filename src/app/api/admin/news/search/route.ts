import { z } from "zod";

import { badGateway, HttpError, unavailable } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { NewsResearchError, searchCurrentNews, signResearchSources } from "@/lib/news";

const searchSchema = z.object({
  query: z.string().trim().min(3).max(200),
  limit: z.number().int().min(1).max(10).optional(),
});

export const POST = route({ access: "news:research", body: searchSchema, requiresDatabase: false }, async ({ body }) => {
  try {
    const sources = await searchCurrentNews(body.query, body.limit);
    return { sources, researchToken: signResearchSources(sources) };
  } catch (error) {
    if (error instanceof NewsResearchError) {
      throw error.status === 503 ? unavailable(error.message) : badGateway(error.message);
    }
    throw error instanceof HttpError ? error : badGateway("News research failed", { cause: error });
  }
});
