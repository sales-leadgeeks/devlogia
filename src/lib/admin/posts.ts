import type { PostStatus, Prisma } from "@prisma/client";

import { findPage } from "@/lib/pagination";
import { prisma } from "@/lib/prisma";

type ListOptions = {
  readonly status?: PostStatus | null;
  /** Part of the title or address. */
  readonly search?: string;
  readonly authorId?: string;
  readonly cursor?: string | null;
  readonly limit: number;
};

/** Everything about a post except its text, which only the editor needs. */
const listSelect = {
  id: true,
  slug: true,
  title: true,
  summary: true,
  coverUrl: true,
  status: true,
  authorId: true,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
  tags: { select: { tag: { select: { id: true, name: true, slug: true } } }, orderBy: { tag: { name: "asc" } } },
} satisfies Prisma.PostSelect;

/** Posts by their last change. */
export async function listPosts({ status, search, authorId, cursor, limit }: ListOptions) {
  const filter: Prisma.PostWhereInput = {
    ...(status ? { status } : {}),
    ...(authorId ? { authorId } : {}),
    ...(search ? { OR: [{ title: { contains: search } }, { slug: { contains: search } }] } : {}),
  };
  const { items, nextCursor } = await findPage({
    cursor,
    limit,
    sortBy: "updatedAt",
    find: ({ where, ...page }) => prisma.post.findMany({ ...page, where: { AND: [where, filter] }, select: listSelect }),
  });
  return { posts: items, nextCursor };
}
