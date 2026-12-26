import { z } from "zod";

import { authorizeAIPost, requireAI, runAITask } from "@/lib/ai/task";
import type { OutlineResult } from "@/lib/ai/types";
import { route } from "@/lib/api/handler";
import { aiRelatedPostsSchema, aiSummarySchema, aiTagsSchema, aiTitleSchema } from "@/lib/validations/ai";
import { idSchema } from "@/lib/validations/common";

const bodySchema = z.object({
  postId: idSchema.optional(),
  topic: aiTitleSchema,
  summary: aiSummarySchema,
  tags: aiTagsSchema,
  relatedPosts: aiRelatedPostsSchema,
});

export const POST = route(
  { access: "ai:use", apiKeyScope: "ai:use", precondition: requireAI, body: bodySchema },
  async ({ user, body }) => {
    await authorizeAIPost(user, body.postId);
    const { result, cached, headers } = await runAITask({
      user,
      postId: body.postId,
      task: "outline",
      prompt: `${body.topic}\n${body.summary ?? ""}`,
      run: (provider) => provider.generateOutline(body),
      output: ({ outline }) => outlineToMdx(outline),
      cache: { input: body, ttlSeconds: 6 * 3600 },
    });

    return Response.json(
      { outline: result.outline, mdx: outlineToMdx(result.outline), usage: result.usage, cached },
      { headers },
    );
  },
);

function outlineToMdx(outline: OutlineResult) {
  const sections = outline.sections
    .map((section) => {
      const heading = `## ${section.heading}`;
      const bullets = section.bullets.map((item) => `- ${item}`).join("\n");
      return `${heading}\n\n${bullets ? `${bullets}\n\n` : ""}`;
    })
    .join("\n");
  const intro = outline.introduction ? `${outline.introduction}\n\n` : "";
  const conclusion = outline.conclusion ? `\n## Conclusion\n\n- ${outline.conclusion}` : "";
  return `${intro}${sections}${conclusion}`.trim();
}
