import { completeText } from "@/lib/ai/client";
import { reviewPrompt } from "@/lib/ai/prompts";
import { requireAI, runAITask } from "@/lib/ai/task";
import { badRequest, notFound } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { prisma } from "@/lib/prisma";
import { idParams } from "@/lib/validations/common";

export const maxDuration = 60;

/** Remarks for the person who reviews a post. They change neither the text nor its status. */
export const POST = route(
  { access: "ai:review_post", precondition: requireAI, params: idParams },
  async ({ user, params: { id } }) => {
    const post = await prisma.post.findUnique({ where: { id }, select: { title: true, summary: true, contentMdx: true } });
    if (!post) {
      throw notFound("Post not found");
    }
    if (!post.contentMdx.trim()) {
      throw badRequest("There is no text to review yet");
    }
    const { result, budget } = await runAITask({
      user,
      postId: id,
      task: "editorial_review",
      input: `${post.title}\n${post.summary ?? ""}\n${post.contentMdx}`,
      run: () => completeText(reviewPrompt(post)),
      output: ({ text }) => text,
    });
    return { review: result.text, advisory: true, usage: result.usage, budget };
  },
);
