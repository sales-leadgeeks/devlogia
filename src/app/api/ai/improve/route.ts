import { z } from "zod";

import { completeJson } from "@/lib/ai/client";
import { improvePrompt } from "@/lib/ai/prompts";
import { STYLES } from "@/lib/ai/styles";
import { authorizeAIPost, requireAI, runAITask } from "@/lib/ai/task";
import { route } from "@/lib/api/handler";
import { AI_MAX_BODY_BYTES, improveSchema } from "@/lib/validations/ai";

export const maxDuration = 60;

const answerSchema = z.object({
  suggestions: z.array(z.object({ before: z.string().min(1), after: z.string().min(1), reason: z.string() })),
});

/** Sentences that could be better, each with a replacement to accept or ignore. */
export const POST = route(
  { access: "ai:use", apiKeyScope: "ai:use", precondition: requireAI, body: improveSchema, maxBodyBytes: AI_MAX_BODY_BYTES },
  async ({ user, body: { postId, content, style } }) => {
    await authorizeAIPost(user, postId);
    const { result, budget } = await runAITask({
      user,
      postId,
      task: "improve",
      input: content,
      run: () => completeJson("suggestions", answerSchema, improvePrompt(content, STYLES[style].description)),
      output: ({ data }) => data.suggestions.map(({ after }) => after).join("\n"),
    });
    // A quote that is not in the text, or is there twice, cannot be replaced safely.
    const suggestions = result.data.suggestions.filter(
      ({ before, after }) => before !== after && content.split(before).length === 2,
    );
    return { suggestions, usage: result.usage, budget };
  },
);
