import { route } from "@/lib/api/handler";
import { commentsOpen, publicComment, submitComment } from "@/lib/comments/service";
import { publiclyVisible } from "@/lib/cms/visibility";
import { isDatabaseEnabled, prisma } from "@/lib/prisma";
import { commentSchema } from "@/lib/validations/comment";
import { idParams } from "@/lib/validations/common";

/** More than fits on a page, less than hurts. Longer discussions show the newest ones. */
const MAX_COMMENTS = 500;

export const GET = route(
  { access: "public", params: idParams, requiresDatabase: false },
  async ({ params: { id } }) => {
    const post = isDatabaseEnabled
      ? await prisma.post.findFirst({ where: { id, ...publiclyVisible() }, select: { publishedAt: true } })
      : null;
    if (!post) {
      return { comments: [], isOpen: false };
    }
    const [comments, isOpen] = await Promise.all([
      prisma.comment.findMany({
        where: { postId: id, status: "APPROVED" },
        orderBy: { createdAt: "desc" },
        take: MAX_COMMENTS,
        select: publicComment,
      }),
      commentsOpen(post),
    ]);
    return { comments: comments.reverse(), isOpen };
  },
);

export const POST = route(
  {
    access: "public",
    params: idParams,
    body: commentSchema,
    rateLimit: { name: "comments", limit: 5, windowMs: 60_000 },
  },
  async ({ params: { id }, body }) => {
    const { status, ...comment } = await submitComment({ ...body, postId: id });
    // A spammer learns nothing: spam looks like every other comment that waits for a decision.
    const isVisible = status === "APPROVED";
    return Response.json(
      { status: isVisible ? "approved" : "pending", comment: isVisible ? comment : null },
      { status: isVisible ? 201 : 202 },
    );
  },
);
