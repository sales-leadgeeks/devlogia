import { forbidden } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { prisma } from "@/lib/prisma";
import { grantScope } from "@/lib/rbac";

export const GET = route({ access: "session" }, async ({ user }) => {
  const scope = grantScope(user, "post:submit_review");
  if (scope === "none") {
    throw forbidden();
  }

  const posts = await prisma.post.findMany({
    where: {
      status: { in: ["IN_REVIEW", "CHANGES_REQUESTED", "APPROVED"] },
      ...(scope === "own" ? { authorId: user.id } : {}),
    },
    orderBy: { updatedAt: "desc" },
    include: {
      author: { select: { id: true, email: true } },
      tags: { include: { tag: true } },
    },
  });

  return { posts };
});
