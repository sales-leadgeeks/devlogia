import { route } from "@/lib/api/handler";
import { applyContentEffects } from "@/lib/cms/effects";
import { withDerivedPublished } from "@/lib/cms/page-status";
import { pages } from "@/lib/cms/pages";
import { prisma } from "@/lib/prisma";
import { restoreSchema, revisionParams } from "@/lib/validations/revision";

export const POST = route(
  { access: "page:update", params: revisionParams, body: restoreSchema },
  async ({ user, params: { id, revisionId }, body }) => {
    const { row, effects } = await pages.restore({ id, revisionId, actor: user, ...body });
    applyContentEffects(effects);

    const revisions = await prisma.pageRevision.findMany({
      where: { pageId: id },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { id: true, reason: true, title: true, contentMdx: true, status: true, createdAt: true },
    });
    return { page: withDerivedPublished(row), revisions };
  },
);
