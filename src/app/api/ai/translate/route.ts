import { translateMdxDocument } from "@/lib/ai/mdx-translator";
import { authorizeAIPost, requireAI, runAITask } from "@/lib/ai/task";
import { route } from "@/lib/api/handler";
import { AI_MAX_BODY_BYTES, translateSchema } from "@/lib/validations/ai";

export const maxDuration = 60;

/**
 * Translates a title, a summary, and a part of a text. Long texts are sent part by part (see
 * `splitMarkdown`), so that no request takes too long and one failure does not cost everything.
 */
export const POST = route(
  { access: "ai:use", apiKeyScope: "ai:use", precondition: requireAI, body: translateSchema, maxBodyBytes: AI_MAX_BODY_BYTES },
  async ({ user, body: { postId, ...texts } }) => {
    await authorizeAIPost(user, postId);
    const { targetLanguage, ...originals } = texts;
    const { result, budget } = await runAITask({
      user,
      postId,
      task: `translate_${targetLanguage}`,
      input: Object.values(originals).filter(Boolean).join("\n"),
      run: () => translateMdxDocument(texts),
      output: ({ translation }) => Object.values(translation).join("\n"),
    });
    return { ...result.translation, targetLanguage, usage: result.usage, budget };
  },
);
