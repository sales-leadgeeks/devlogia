import { z } from "zod";

import { completeJson } from "@/lib/ai/client";
import { outlinePrompt } from "@/lib/ai/prompts";
import { authorizeAIPost, requireAI, runAITask } from "@/lib/ai/task";
import { route } from "@/lib/api/handler";
import { AI_MAX_BODY_BYTES, outlineSchema } from "@/lib/validations/ai";

export const maxDuration = 60;

const line = z.string().trim().min(1);
const answerSchema = z.object({ sections: z.array(z.object({ heading: line, points: z.array(line) })).min(1) });
type Section = z.infer<typeof answerSchema>["sections"][number];

const singleLine = (text: string) => text.replace(/\s+/g, " ").replace(/^#+\s*/, "");
const toMarkdown = (sections: readonly Section[]) =>
  sections
    .map(({ heading, points }) => [`## ${singleLine(heading)}`, points.map((point) => `- ${singleLine(point)}`).join("\n")].filter(Boolean).join("\n\n"))
    .join("\n\n");

/** An outline as Markdown headings and points. */
export const POST = route(
  { access: "ai:use", apiKeyScope: "ai:use", precondition: requireAI, body: outlineSchema, maxBodyBytes: AI_MAX_BODY_BYTES },
  async ({ user, body: { postId, ...post } }) => {
    await authorizeAIPost(user, postId);
    const { result, budget } = await runAITask({
      user,
      postId,
      task: "outline",
      input: `${post.title}\n${post.summary ?? ""}`,
      run: () => completeJson("outline", answerSchema, outlinePrompt(post)),
      output: ({ data }) => toMarkdown(data.sections),
    });
    return { mdx: toMarkdown(result.data.sections), sections: result.data.sections, usage: result.usage, budget };
  },
);
