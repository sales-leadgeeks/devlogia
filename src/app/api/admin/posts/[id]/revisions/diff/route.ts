import { notFound } from "@/lib/api/errors";
import { authorize, route } from "@/lib/api/handler";
import { diffRevisions } from "@/lib/cms/line-diff";
import { prisma } from "@/lib/prisma";
import { idParams } from "@/lib/validations/common";
import { revisionDiffQuery } from "@/lib/validations/revision";

const select = { id: true, title: true, contentMdx: true, createdAt: true } as const;

export const GET = route(
  { access: "session", params: idParams, query: revisionDiffQuery },
  async ({ user, params: { id }, query }) => {
    const post = await prisma.post.findUnique({
      where: { id },
      select: { id: true, title: true, slug: true, authorId: true },
    });
    if (!post) {
      throw notFound("Post not found");
    }
    authorize(user, "post:view", post);

    const [from, to] = await Promise.all([
      prisma.postRevision.findFirst({ where: { id: query.from, postId: id }, select }),
      prisma.postRevision.findFirst({ where: { id: query.to, postId: id }, select }),
    ]);
    if (!from || !to) {
      throw notFound("One or both revisions not found");
    }

    return { post: { id: post.id, title: post.title, slug: post.slug }, ...diffRevisions(from, to) };
  },
);
