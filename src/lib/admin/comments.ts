import type { CommentStatus } from "@prisma/client";

import { commentFilter } from "@/lib/comments/service";
import { findPage } from "@/lib/pagination";
import { prisma } from "@/lib/prisma";

type ListOptions = {
  readonly status?: CommentStatus;
  readonly search?: string;
  readonly authorId?: string;
  readonly cursor?: string | null;
  readonly limit: number;
};

export async function listComments({ cursor, limit, ...filter }: ListOptions) {
  const [{ items, nextCursor }, groups] = await Promise.all([
    findPage({
      cursor,
      limit,
      sortBy: "createdAt",
      find: ({ where, ...page }) =>
        prisma.comment.findMany({
          ...page,
          where: { AND: [where, commentFilter(filter)] },
          select: {
            id: true,
            postId: true,
            parentId: true,
            authorName: true,
            authorEmail: true,
            content: true,
            status: true,
            flags: true,
            createdAt: true,
            post: { select: { title: true, slug: true } },
          },
        }),
    }),
    prisma.comment.groupBy({
      by: ["status"],
      where: commentFilter({ ...filter, status: undefined }),
      _count: { _all: true },
    }),
  ]);
  const count = (status: CommentStatus) => groups.find((group) => group.status === status)?._count._all ?? 0;
  return {
    comments: items.map((comment) => ({ ...comment, createdAt: comment.createdAt.toISOString() })),
    nextCursor,
    counts: { PENDING: count("PENDING"), APPROVED: count("APPROVED"), SPAM: count("SPAM") },
  };
}

export type AdminComment = Awaited<ReturnType<typeof listComments>>["comments"][number];
