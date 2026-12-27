import { notFound } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { prisma } from "@/lib/prisma";
import { revisionParams } from "@/lib/validations/revision";

export const GET = route(
  { access: "page:view", params: revisionParams },
  async ({ params: { id, revisionId } }) => {
    const page = await prisma.page.findUnique({
      where: { id },
      select: { id: true, title: true, slug: true, contentMdx: true },
    });
    if (!page) {
      throw notFound("Page not found");
    }

    const revision = await prisma.pageRevision.findFirst({
      where: { id: revisionId, pageId: id },
      select: {
        id: true,
        title: true,
        slug: true,
        contentMdx: true,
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

    return { page, revision };
  },
);
