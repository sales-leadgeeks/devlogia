import type { Prisma } from "@prisma/client";
import { z } from "zod";

import { forbidden } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { prisma } from "@/lib/prisma";
import { grantScope } from "@/lib/rbac";

const querySchema = z.object({
  status: z.enum(["APPROVED", "PENDING", "SPAM"]).optional(),
});

export const GET = route({ access: "session", query: querySchema }, async ({ user, query }) => {
  const scope = grantScope(user, "comment:view");
  if (scope === "none") {
    throw forbidden();
  }

  const where: Prisma.CommentWhereInput = {
    status: query.status,
    // Writers see the discussion on their own posts only: comments carry visitor email addresses.
    ...(scope === "own" ? { post: { authorId: user.id } } : {}),
  };
  const comments = await prisma.comment.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      id: true,
      postId: true,
      parentId: true,
      authorName: true,
      authorEmail: true,
      content: true,
      status: true,
      createdAt: true,
      post: { select: { title: true, slug: true } },
    },
  });

  return { comments };
});
