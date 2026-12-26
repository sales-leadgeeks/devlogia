import { notFound } from "@/lib/api/errors";
import { authorize, route } from "@/lib/api/handler";
import { prisma } from "@/lib/prisma";
import { idParams } from "@/lib/validations/common";
import { revisionListQuery } from "@/lib/validations/revision";

export const GET = route(
  { access: "session", params: idParams, query: revisionListQuery },
  async ({ user, params: { id }, query: { limit, cursor } }) => {
    const post = await prisma.post.findUnique({
      where: { id },
      select: { id: true, title: true, slug: true, authorId: true },
    });
    if (!post) {
      throw notFound("Post not found");
    }
    authorize(user, "post:view", post);

    const revisions = await prisma.postRevision.findMany({
      where: { postId: id, ...(cursor ? { createdAt: { lt: new Date(cursor) } } : {}) },
      orderBy: { createdAt: "desc" },
      take: limit + 1,
      select: {
        id: true,
        title: true,
        slug: true,
        summary: true,
        status: true,
        publishedAt: true,
        reason: true,
        createdAt: true,
        userId: true,
      },
    });
    const page = revisions.slice(0, limit);

    return {
      post: { id: post.id, title: post.title, slug: post.slug },
      revisions: page,
      nextCursor: revisions.length > limit ? page.at(-1)?.createdAt.toISOString() : undefined,
    };
  },
);
