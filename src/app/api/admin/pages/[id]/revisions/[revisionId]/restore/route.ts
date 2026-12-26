import { notFound } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { withDerivedPublished } from "@/lib/cms/page-status";
import { restorePageRevision } from "@/lib/cms/revisions";
import { prisma } from "@/lib/prisma";
import { revisionParams } from "@/lib/validations/revision";

export const POST = route(
  { access: "page:update", params: revisionParams },
  async ({ user, params: { id, revisionId } }) => {
    if (!(await restorePageRevision({ prisma, pageId: id, revisionId, userId: user.id }))) {
      throw notFound("Revision not found");
    }

    const page = await prisma.page.findUnique({ where: { id } });
    if (!page) {
      throw notFound("Page not found");
    }
    const revisions = await prisma.pageRevision.findMany({
      where: { pageId: id },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { id: true, reason: true, title: true, contentMdx: true, createdAt: true },
    });
    return { page: withDerivedPublished(page), revisions };
  },
);
