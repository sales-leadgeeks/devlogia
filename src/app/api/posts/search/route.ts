import { z } from "zod";

import { route } from "@/lib/api/handler";
import { publiclyVisible } from "@/lib/cms/visibility";
import { isDatabaseEnabled, prisma } from "@/lib/prisma";

const querySchema = z.object({ q: z.string().trim().max(200).default("") });

export const GET = route(
  {
    access: "public",
    apiKeyScope: "posts:read",
    query: querySchema,
    rateLimit: { name: "search", limit: 60, windowMs: 60_000 },
    requiresDatabase: false,
  },
  async ({ query: { q: query } }) => {
    if (!query || !isDatabaseEnabled) {
      return { results: [] };
    }

    const qLower = query.toLowerCase();

    // Query published posts with tags and content vectors
    const posts = await prisma.post.findMany({
      where: {
        ...publiclyVisible(),
        OR: [
          { title: { contains: query } },
          { summary: { contains: query } },
          { contentMdx: { contains: query } },
          { tags: { some: { tag: { name: { contains: query } } } } },
        ],
      },
      orderBy: { publishedAt: "desc" },
      take: 20,
      select: {
        id: true,
        slug: true,
        title: true,
        summary: true,
        coverUrl: true,
        publishedAt: true,
        tags: { select: { tag: { select: { name: true, slug: true } } } },
        embedding: { select: { dimension: true } },
        contentVector: { select: { topicTags: true } },
      },
    });

    const results = posts.map((post) => {
      let score = 0;
      const matchType: string[] = [];

      if (post.title.toLowerCase().includes(qLower)) {
        score += 1.0;
        matchType.push("Title Match");
      }

      if (post.summary?.toLowerCase().includes(qLower)) {
        score += 0.6;
        matchType.push("Summary Match");
      }

      const hasTagMatch = post.tags.some(({ tag }) => tag.name.toLowerCase().includes(qLower));
      if (hasTagMatch) {
        score += 0.8;
        matchType.push("Tag Match");
      }

      if (post.embedding || post.contentVector) {
        score += 0.4;
        matchType.push("Vector Match");
      }

      return {
        id: post.id,
        slug: post.slug,
        title: post.title,
        summary: post.summary,
        coverUrl: post.coverUrl,
        publishedAt: post.publishedAt,
        tags: post.tags.map(({ tag }) => tag.name),
        score,
        matchType: matchType.length ? matchType : ["Content Match"],
      };
    });

    // Sort by relevance score descending
    results.sort((a, b) => b.score - a.score);

    return { results, query };
  },
);
