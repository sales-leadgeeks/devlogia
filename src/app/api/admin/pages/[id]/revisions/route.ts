import { notFound } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { prisma } from "@/lib/prisma";
import { idParams } from "@/lib/validations/common";
import { revisionListQuery } from "@/lib/validations/revision";

export const GET = route(
  { access: "page:view", params: idParams, query: revisionListQuery },
  async ({ params: { id }, query: { limit, cursor } }) => {
    const page = await prisma.page.findUnique({ where: { id }, select: { id: true, title: true, slug: true } });
    if (!page) {
      throw notFound("Page not found");
    }

    const revisions = await prisma.pageRevision.findMany({
      where: { pageId: id, ...(cursor ? { createdAt: { lt: new Date(cursor) } } : {}) },
      orderBy: { createdAt: "desc" },
      take: limit + 1,
      select: {
        id: true,
        title: true,
        slug: true,
        status: true,
        publishedAt: true,
        reason: true,
        createdAt: true,
        userId: true,
      },
    });
    const visible = revisions.slice(0, limit);

    return {
      page,
      revisions: visible,
      nextCursor: revisions.length > limit ? visible.at(-1)?.createdAt.toISOString() : undefined,
    };
  },
);
