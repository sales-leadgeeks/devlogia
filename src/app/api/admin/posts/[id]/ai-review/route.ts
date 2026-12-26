import { requireAI, runAITask } from "@/lib/ai/task";
import { badRequest, notFound } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { prisma } from "@/lib/prisma";
import { idParams } from "@/lib/validations/common";

const MAX_DRAFT_LENGTH = 12_000;

export const POST = route(
  { access: "ai:review_post", precondition: requireAI, params: idParams },
  async ({ user, params: { id } }) => {
    const post = await prisma.post.findUnique({
      where: { id },
      select: { id: true, title: true, summary: true, contentMdx: true, status: true },
    });
    if (!post) {
      throw notFound("Post not found");
    }
    if (!post.contentMdx.trim()) {
      throw badRequest("Add draft content before requesting editorial AI feedback");
    }

    const content = post.contentMdx.slice(0, MAX_DRAFT_LENGTH);
    const { result, headers } = await runAITask({
      user,
      postId: post.id,
      task: "editorial_review",
      prompt: `Title: ${post.title}\nSummary: ${post.summary ?? ""}\nStatus: ${post.status}\n\nDraft:\n${content}`,
      run: (provider) =>
        provider.writer({
          action: "editorial_review",
          title: post.title,
          summary: post.summary ?? undefined,
          content,
          styleGuide: "Provide advisory feedback only. Human editorial approval is required before publishing.",
        }),
      output: (completion) => completion.content,
    });

    return Response.json({ review: result.content.trim(), advisory: true, usage: result.usage }, { headers });
  },
);
