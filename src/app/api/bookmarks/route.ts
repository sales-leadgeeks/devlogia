import { z } from "zod";

import { notFound } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { publiclyVisible } from "@/lib/cms/visibility";
import { isDatabaseEnabled, prisma } from "@/lib/prisma";
import { idSchema } from "@/lib/validations/common";

const postSelect = {
  id: true,
  slug: true,
  title: true,
  summary: true,
  coverUrl: true,
  publishedAt: true,
  tags: { select: { tag: { select: { name: true, slug: true } } } },
} as const;

const MAX_BOOKMARKS = 200;

const querySchema = z.object({
  /** Posts a guest has saved in the browser, separated by commas. */
  ids: z
    .string()
    .max(MAX_BOOKMARKS * 40)
    .transform((value) => value.split(",").filter(Boolean).slice(0, MAX_BOOKMARKS))
    .pipe(z.array(idSchema))
    .default([]),
});

/** The reading list of the signed-in user, or for guests the posts their browser asks for. */
export const GET = route({ access: "optional", query: querySchema, requiresDatabase: false }, async ({ user, query: { ids } }) => {
  if (!isDatabaseEnabled) {
    return { bookmarks: [] };
  }
  if (!user) {
    const posts =
      ids.length > 0 ? await prisma.post.findMany({ where: { id: { in: ids }, ...publiclyVisible() }, select: postSelect }) : [];
    const byId = new Map(posts.map((post) => [post.id, post]));
    return { bookmarks: ids.flatMap((postId) => (byId.has(postId) ? [{ postId, post: byId.get(postId) }] : [])) };
  }

  const bookmarks = await prisma.bookmark.findMany({
    where: { userId: user.id, post: publiclyVisible() },
    orderBy: { createdAt: "desc" },
    take: MAX_BOOKMARKS,
    select: { id: true, postId: true, createdAt: true, post: { select: postSelect } },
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
