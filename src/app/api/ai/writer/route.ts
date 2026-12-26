import { z } from "zod";

import { authorizeAIPost, requireAI, runAITask } from "@/lib/ai/task";
import { badRequest } from "@/lib/api/errors";
import { authorizeGlobal, route } from "@/lib/api/handler";
import { verifyResearchSources } from "@/lib/news";
import {
  AI_MAX_BODY_BYTES,
  aiContentSchema,
  aiGuideSchema,
  aiRelatedPostsSchema,
  aiSummarySchema,
  aiTagsSchema,
} from "@/lib/validations/ai";
import { idSchema } from "@/lib/validations/common";

const bodySchema = z.object({
  postId: idSchema.optional(),
  action: z.enum([
    "draft",
    "continue",
    "rewrite_clarity",
    "rewrite_concise",
    "translate_en",
    "translate_id",
    "draft_from_sources",
  ]),
  title: z.string().min(1).max(300),
  summary: aiSummarySchema,
  tags: aiTagsSchema,
  content: aiContentSchema.default(""),
  selection: aiContentSchema.default(""),
  language: z.enum(["id", "en"]).optional(),
  targetLanguage: z.enum(["id", "en"]).optional(),
  toneGuide: aiGuideSchema,
  styleGuide: aiGuideSchema,
  relatedPosts: aiRelatedPostsSchema,
  researchToken: z.string().max(20_000).optional(),
  sourceUrls: z.array(z.url()).min(1).max(6).optional(),
});

export const POST = route(
  {
    access: "ai:use",
    apiKeyScope: "ai:use",
    precondition: requireAI,
    body: bodySchema,
    maxBodyBytes: AI_MAX_BODY_BYTES,
  },
  async ({ user, body: { researchToken, sourceUrls, postId, ...body } }) => {
    let sources: ReturnType<typeof verifyResearchSources> = null;
    if (body.action === "draft_from_sources") {
      authorizeGlobal(user, "news:research", "Only administrators can draft from current-news sources");
      sources = verifyResearchSources(researchToken ?? "", sourceUrls ?? []);
      if (!sources?.length) {
        throw badRequest("Selected research sources have expired or are invalid. Search again.");
      }
    }
    await authorizeAIPost(user, postId);

    const { result, headers } = await runAITask({
      user,
      postId,
      task: body.action,
      prompt: JSON.stringify(body),
      async run(provider) {
        const completion = await provider.writer({ ...body, researchSources: sources ?? undefined });
        return sources ? { ...completion, content: withCitations(completion.content, sources) } : completion;
      },
      output: ({ content }) => content,
    });

    return new Response(streamText(result.content), {
      headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" },
    });
  },
);

/** The model's own source list cannot be trusted, so it is replaced with the verified one. */
function withCitations(content: string, sources: readonly Parameters<typeof formatSourceCitation>[0][]) {
  const body = content.replace(/\n*## Sources[\s\S]*$/i, "").trim();
  return `${body}\n\n## Sources\n${sources.map(formatSourceCitation).join("\n")}`;
}

function formatSourceCitation(source: { title: string; url: string; publisher: string; publishedAt: string }) {
  const title = source.title.replace(/([\\[\]])/g, "\\$1");
  return `- [${title}](${source.url}) — ${source.publisher}, ${new Date(source.publishedAt).toLocaleDateString("en-CA")}`;
}

function streamText(content: string) {
  const encoder = new TextEncoder();
  const chunks = chunkContent(content);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

function chunkContent(content: string) {
  const parts: string[] = [];
  const step = 256;
  for (let index = 0; index < content.length; index += step) {
    parts.push(content.slice(index, index + step));
  }
  return parts;
}
