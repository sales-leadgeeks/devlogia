import { z } from "zod";

import { LOCALES } from "@/i18n/config";
import { route } from "@/lib/api/handler";
import { isDatabaseEnabled } from "@/lib/prisma";
import { searchPosts } from "@/lib/search/posts";
import { pageQuery } from "@/lib/validations/common";

const querySchema = z.object({
  q: z.string().trim().max(200).default(""),
  /** The slug of a tag. */
  tag: z.string().trim().max(191).optional(),
  /** Published in this year. */
  year: z.coerce.number().int().min(1970).max(9999).optional(),
  sort: z.enum(["relevance", "newest"]).default("relevance"),
  /** The language of the reader. Translations into it are searched and shown. */
  locale: z.enum(LOCALES).default("en"),
  ...pageQuery,
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const GET = route(
  {
    access: "public",
    apiKeyScope: "posts:read",
    query: querySchema,
    rateLimit: { name: "search", limit: 60, windowMs: 60_000 },
    requiresDatabase: false,
  },
  async ({ query: { q, ...options } }) =>
    q && isDatabaseEnabled
      ? searchPosts({ query: q, ...options })
      : { query: q, correctedQuery: null, results: [], nextCursor: null },
);
