import { z } from "zod";

import { completeJson } from "@/lib/ai/client";
import { metadataPrompt } from "@/lib/ai/prompts";
import { authorizeAIPost, requireAI, runAITask } from "@/lib/ai/task";
import { route } from "@/lib/api/handler";
import { ensureUniqueSlug } from "@/lib/cms/slugs";
import { prisma } from "@/lib/prisma";
import { slugify } from "@/lib/utils";
import { AI_MAX_BODY_BYTES, metadataSchema } from "@/lib/validations/ai";

export const maxDuration = 60;

const line = z.string().trim().min(1);
const answerSchema = z.object({
  titles: z.array(line.max(180)).min(1),
  summary: line.max(320),
  slug: line,
  tags: z.array(z.string()),
});

/** Titles, a summary, an address and tags for an article. The address is one that is still free. */
export const POST = route(
  { access: "ai:use", apiKeyScope: "ai:use", precondition: requireAI, body: metadataSchema, maxBodyBytes: AI_MAX_BODY_BYTES },
  async ({ user, body: { postId, ...post } }) => {
    await authorizeAIPost(user, postId);
    const { result, budget } = await runAITask({
      user,
      postId,
      task: "seo",
      input: `${post.title}\n${post.summary ?? ""}\n${post.content}`,
      run: () => completeJson("metadata", answerSchema, metadataPrompt(post)),
      output: ({ data }) => [...data.titles, data.summary, ...data.tags].join("\n"),
    });
    const { titles, summary, slug, tags } = result.data;
    const wanted = (slugify(slug) || slugify(titles[0])).slice(0, 80);
    return {
      suggestion: {
        titles: [...new Set(titles)].slice(0, 5),
        summary,
        slug: wanted ? await ensureUniqueSlug(prisma.post, wanted, postId ?? undefined) : "",
        tags: [...new Set(tags.map((tag) => tag.replace(/^#/, "").trim()).filter((tag) => tag && tag.length <= 100))].slice(0, 6),
      },
      usage: result.usage,
      budget,
    };
  },
);
