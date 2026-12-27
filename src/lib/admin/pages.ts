import type { PostStatus, Prisma } from "@prisma/client";

import { findPage } from "@/lib/pagination";
import { prisma } from "@/lib/prisma";

type ListOptions = {
  readonly status?: PostStatus | null;
  readonly search?: string;
  readonly cursor?: string | null;
  readonly limit: number;
};

/** Pages by their last change, without their text. */
export async function listPages({ status, search, cursor, limit }: ListOptions) {
  const filter: Prisma.PageWhereInput = {
    ...(status ? { status } : {}),
    ...(search ? { OR: [{ title: { contains: search } }, { slug: { contains: search } }] } : {}),
  };
  const { items, nextCursor } = await findPage({
    cursor,
    limit,
    sortBy: "updatedAt",
    find: ({ where, ...page }) =>
      prisma.page.findMany({
        ...page,
        where: { AND: [where, filter] },
        select: { id: true, title: true, slug: true, status: true, authorId: true, publishedAt: true, createdAt: true, updatedAt: true },
      }),
  });
  return { pages: items, nextCursor };
}
