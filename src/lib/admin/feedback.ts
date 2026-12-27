import { findPage } from "@/lib/pagination";
import { prisma } from "@/lib/prisma";

type ListOptions = { readonly authorId?: string; readonly cursor?: string | null; readonly limit: number };

/** Notes from readers, newest first. */
export async function listFeedback({ authorId, cursor, limit }: ListOptions) {
  const { items, nextCursor } = await findPage({
    cursor,
    limit,
    sortBy: "createdAt",
    find: ({ where, ...page }) =>
      prisma.readerFeedback.findMany({
        ...page,
        where: { AND: [where, authorId ? { post: { authorId } } : {}] },
        select: { id: true, message: true, createdAt: true, post: { select: { id: true, title: true } } },
      }),
  });
  return { feedback: items.map((item) => ({ ...item, createdAt: item.createdAt.toISOString() })), nextCursor };
}
