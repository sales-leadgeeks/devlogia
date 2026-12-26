import { z } from "zod";

import { cosineSimilarity, generateEmbedding } from "@/lib/ai/embeddings";
import { authorizeAIPost, requireAI, runAITask } from "@/lib/ai/task";
import type { SeoSuggestion, SEOValidation } from "@/lib/ai/types";
import { route } from "@/lib/api/handler";
import { ensureUniqueSlug } from "@/lib/cms/slugs";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { slugify } from "@/lib/utils";
import { AI_MAX_BODY_BYTES, aiContentSchema, aiSummarySchema, aiTitleSchema } from "@/lib/validations/ai";
import { idSchema } from "@/lib/validations/common";

const bodySchema = z.object({
  postId: idSchema.optional(),
  title: aiTitleSchema,
  summary: aiSummarySchema,
  content: aiContentSchema.min(20),
  language: z.string().max(35).optional(),
});

/** Above this cosine similarity two titles compete for the same searches. */
const SIMILAR_TITLE_THRESHOLD = 0.82;
const COMPARED_TITLES = 50;

export const POST = route(
  {
    access: "ai:use",
    apiKeyScope: "ai:use",
    precondition: requireAI,
    body: bodySchema,
    maxBodyBytes: AI_MAX_BODY_BYTES,
  },
  async ({ user, body }) => {
    await authorizeAIPost(user, body.postId);
    const { result, cached, headers } = await runAITask({
      user,
      postId: body.postId,
      task: "seo",
      prompt: `${body.title}\n${body.summary ?? ""}\n${body.content}`,
      run: (provider) => provider.optimizeSeo(body),
      output: ({ suggestion }) => `${suggestion.title}\n${suggestion.metaDescription}\n${suggestion.faqs.join("\n")}`,
      cache: { input: body, ttlSeconds: 12 * 3600 },
    });

    // Never cached: whether a slug is free changes with every post.
    const suggestion = await validateSuggestion(result.suggestion, body.postId);
    return Response.json({ suggestion, usage: result.usage, cached }, { headers });
  },
);

async function validateSuggestion(suggestion: SeoSuggestion, postId: string | undefined) {
  const slug = slugify(suggestion.slug || suggestion.title).slice(0, 80);
  const availableSlug = slug ? await ensureUniqueSlug(prisma.post, slug, postId) : slug;
  const validation: SEOValidation = {
    slugAvailable: availableSlug === slug,
    conflictingTitles: await findSimilarTitles(suggestion.title, postId),
  };

  return {
    ...suggestion,
    title: suggestion.title.slice(0, 60),
    metaDescription: suggestion.metaDescription.slice(0, 155),
    slug: availableSlug,
    validation,
  };
}

async function findSimilarTitles(title: string, postId: string | undefined) {
  try {
    const posts = await prisma.post.findMany({
      where: postId ? { id: { not: postId } } : undefined,
      select: { id: true, title: true },
      orderBy: { updatedAt: "desc" },
      take: COMPARED_TITLES,
    });
    const base = await generateEmbedding(title);
    const compared = await Promise.all(
      posts.map(async (post) => ({
        ...post,
        similarity: Number(cosineSimilarity(base.vector, (await generateEmbedding(post.title)).vector).toFixed(3)),
      })),
    );
    return compared.filter((post) => post.similarity >= SIMILAR_TITLE_THRESHOLD);
  } catch (error) {
    // Only a hint for the author, so the suggestion is still useful without it.
    logger.warn({ err: error }, "Could not compare titles for the SEO suggestion");
    return [];
  }
}
