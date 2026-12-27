import { writingPrompt, type NewsSource } from "@/lib/ai/prompts";
import { authorizeAIPost, requireAI, streamAITask } from "@/lib/ai/task";
import { badRequest } from "@/lib/api/errors";
import { authorizeGlobal, route } from "@/lib/api/handler";
import { verifyResearchSources } from "@/lib/news";
import { AI_MAX_BODY_BYTES, writerSchema } from "@/lib/validations/ai";

/** Long answers take time. The function must not end before they do. */
export const maxDuration = 60;

/** Writes text for the editor and sends it while it is written. Nothing is saved. */
export const POST = route(
  { access: "ai:use", apiKeyScope: "ai:use", precondition: requireAI, body: writerSchema, maxBodyBytes: AI_MAX_BODY_BYTES },
  async ({ user, body: { researchToken, sourceUrls, postId, ...body } }) => {
    let sources: NewsSource[] | null = null;
    if (body.action === "draft_from_sources") {
      authorizeGlobal(user, "news:research", "Only administrators can draft from current-news sources");
      sources = verifyResearchSources(researchToken ?? "", sourceUrls ?? []);
      if (!sources?.length) {
        throw badRequest("Selected research sources have expired or are invalid. Search again.");
      }
    }
    await authorizeAIPost(user, postId);

    return streamAITask({
      user,
      postId,
      task: body.action,
      input: [body.title, body.summary, body.instructions, body.selection || body.content].filter(Boolean).join("\n"),
      prompt: writingPrompt({ ...body, sources: sources ?? undefined }),
      ending: sources ? `\n\n## Sources\n\n${sources.map(formatSource).join("\n")}` : undefined,
    });
  },
);

/** Titles and names come from a news service, so they must not contain Markdown or MDX of their own. */
const plain = (text: string) => text.replace(/[\\[\]<>{}`*_]/g, (character) => `\\${character}`).replace(/\s+/g, " ");

/** The list comes from here and not from the model, which could change a link. */
function formatSource({ title, url, publisher, publishedAt }: NewsSource) {
  const address = new URL(url).href.replace(/[()]/g, (character) => (character === "(" ? "%28" : "%29"));
  return `- [${plain(title)}](${address}), ${plain(publisher)}, ${new Date(publishedAt).toLocaleDateString("en-CA")}`;
}
