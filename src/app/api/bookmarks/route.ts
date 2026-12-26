import { z } from "zod";

import { notFound } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { publiclyVisible } from "@/lib/cms/visibility";
import { isDatabaseEnabled, prisma } from "@/lib/prisma";
import { idSchema } from "@/lib/validations/common";

export const GET = route({ access: "optional", requiresDatabase: false }, async ({ user }) => {
  if (!user || !isDatabaseEnabled) {
    return { bookmarks: [] };
  }

  const bookmarks = await prisma.bookmark.findMany({
    where: { userId: user.id, post: publiclyVisible() },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      postId: true,
      createdAt: true,
      post: {
        select: {
          id: true,
          slug: true,
          title: true,
          summary: true,
          coverUrl: true,
          publishedAt: true,
          tags: { select: { tag: { select: { name: true, slug: true } } } },
        },
      },
    },
  });
  return { bookmarks };
});

/** Toggles a bookmark. Guests keep their list in the browser, so there is nothing to store. */
export const POST = route(
  {
    access: "optional",
    body: z.object({ postId: idSchema }),
    rateLimit: { name: "bookmarks", limit: 60, windowMs: 60_000 },
    requiresDatabase: false,
  },
  async ({ user, body: { postId } }) => {
    if (!user || !isDatabaseEnabled) {
      return { bookmarked: true, guest: true };
    }

    const removed = await prisma.bookmark.deleteMany({ where: { userId: user.id, postId } });
    if (removed.count > 0) {
      return { bookmarked: false };
    }
    if (!(await prisma.post.findFirst({ where: { id: postId, ...publiclyVisible() }, select: { id: true } }))) {
      throw notFound("Post not found");
    }
    await prisma.bookmark.create({ data: { userId: user.id, postId } });
    return { bookmarked: true };
  },
);
