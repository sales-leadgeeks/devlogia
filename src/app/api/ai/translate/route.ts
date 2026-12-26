import { z } from "zod";

import { SUPPORTED_LANGUAGES, translateMdxDocument } from "@/lib/ai/mdx-translator";
import { authorizeAIPost, requireAI, runAITask } from "@/lib/ai/task";
import { route } from "@/lib/api/handler";
import { AI_MAX_BODY_BYTES, aiContentSchema, aiSummarySchema } from "@/lib/validations/ai";
import { idSchema } from "@/lib/validations/common";

const bodySchema = z.object({
  postId: idSchema.optional(),
  title: z.string().min(1).max(300),
  summary: aiSummarySchema,
  contentMdx: aiContentSchema.min(1),
  targetLanguage: z.enum(SUPPORTED_LANGUAGES.map(({ code }) => code)),
});

export const POST = route(
  {
    access: "ai:use",
    apiKeyScope: "ai:use",
    precondition: requireAI,
    body: bodySchema,
    maxBodyBytes: AI_MAX_BODY_BYTES,
  },
  async ({ user, body: { postId, ...document } }) => {
    await authorizeAIPost(user, postId);
    const { result, headers } = await runAITask({
      user,
      postId,
      task: `translate_${document.targetLanguage}`,
      prompt: JSON.stringify(document),
      run: () => translateMdxDocument(document),
      output: ({ title, summary, contentMdx }) => `${title}\n${summary}\n${contentMdx}`,
    });

    return Response.json(result, { headers });
  },
);
