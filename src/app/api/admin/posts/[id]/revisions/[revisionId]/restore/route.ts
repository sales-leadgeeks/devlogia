import { route } from "@/lib/api/handler";
import { applyContentEffects } from "@/lib/cms/effects";
import { posts } from "@/lib/cms/posts";
import { prisma } from "@/lib/prisma";
import { restoreSchema, revisionParams } from "@/lib/validations/revision";

export const POST = route(
  { access: "session", params: revisionParams, body: restoreSchema },
  async ({ user, params: { id, revisionId }, body }) => {
    const { row, effects } = await posts.restore({ id, revisionId, actor: user, ...body });
    applyContentEffects(effects);

    const revisions = await prisma.postRevision.findMany({
      where: { postId: id },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { id: true, reason: true, title: true, summary: true, contentMdx: true, status: true, createdAt: true },
    });
    return { post: row, revisions };
  },
);
