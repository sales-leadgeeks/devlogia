import { notFound } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { diffRevisions } from "@/lib/cms/line-diff";
import { prisma } from "@/lib/prisma";
import { idParams } from "@/lib/validations/common";
import { revisionDiffQuery } from "@/lib/validations/revision";

const select = { id: true, title: true, contentMdx: true, createdAt: true } as const;

export const GET = route(
  { access: "page:view", params: idParams, query: revisionDiffQuery },
  async ({ params: { id }, query }) => {
    const page = await prisma.page.findUnique({ where: { id }, select: { id: true, title: true, slug: true } });
    if (!page) {
      throw notFound("Page not found");
    }

    const [from, to] = await Promise.all([
      prisma.pageRevision.findFirst({ where: { id: query.from, pageId: id }, select }),
      prisma.pageRevision.findFirst({ where: { id: query.to, pageId: id }, select }),
    ]);
    if (!from || !to) {
      throw notFound("One or both revisions not found");
    }

    return { page, ...diffRevisions(from, to) };
  },
);
