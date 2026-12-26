import { route } from "@/lib/api/handler";
import { applyContentEffects } from "@/lib/cms/effects";
import { describeAction } from "@/lib/cms/lifecycle";
import { posts } from "@/lib/cms/posts";
import { prisma } from "@/lib/prisma";
import { idParams } from "@/lib/validations/common";
import { reviewSchema } from "@/lib/validations/post";

/** Moves a post through the editorial workflow without touching its content. */
export const POST = route(
  { access: "session", params: idParams, body: reviewSchema },
  async ({ user, params: { id }, body: { publishedAt, ...body } }) => {
    const { row, effects } = await posts.transition({ id, actor: user, publishAt: publishedAt, ...body });
    applyContentEffects(effects);

    const author = await prisma.user.findUnique({ where: { id: row.authorId }, select: { id: true, email: true } });
    return { post: { ...row, author }, message: describeAction("post", body.action) };
  },
);
