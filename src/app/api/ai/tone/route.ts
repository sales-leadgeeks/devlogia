import { z } from "zod";

import { authorizeAIPost, requireAI, runAITask } from "@/lib/ai/task";
import { route } from "@/lib/api/handler";
import { AI_MAX_BODY_BYTES, aiContentSchema } from "@/lib/validations/ai";
import { idSchema } from "@/lib/validations/common";

const bodySchema = z.object({
  postId: idSchema.optional(),
  content: aiContentSchema.min(20),
  preset: z.enum(["Technical Guide", "Narrative Devlog", "Brief Note"]).optional(),
});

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
    const { result, headers } = await runAITask({
      user,
      postId: body.postId,
      task: "tone",
      prompt: body.content,
      run: (provider) => provider.analyzeTone(body.content, body.preset),
    });

    return Response.json({ analysis: result.analysis, usage: result.usage }, { headers });
  },
);
