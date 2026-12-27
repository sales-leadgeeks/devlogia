import { notFound } from "@/lib/api/errors";
import { authorize, route } from "@/lib/api/handler";
import { prisma } from "@/lib/prisma";
import { revisionParams } from "@/lib/validations/revision";

export const GET = route(
  { access: "session", params: revisionParams },
  async ({ user, params: { id, revisionId } }) => {
    const post = await prisma.post.findUnique({
      where: { id },
      select: { id: true, title: true, slug: true, contentMdx: true, authorId: true },
    });
    if (!post) {
      throw notFound("Post not found");
    }
    authorize(user, "post:view", post);

    const revision = await prisma.postRevision.findFirst({
      where: { id: revisionId, postId: id },
      select: {
        id: true,
        title: true,
        slug: true,
        summary: true,
        contentMdx: true,
        coverUrl: true,
        seoTitle: true,
        seoDescription: true,
        canonicalUrl: true,
        ogImageUrl: true,
        status: true,
        publishedAt: true,
        reason: true,
        createdAt: true,
        userId: true,
      },
    });
    if (!revision) {
      throw notFound("Revision not found");
    }

    return { post: { id: post.id, title: post.title, slug: post.slug, contentMdx: post.contentMdx }, revision };
  },
);
