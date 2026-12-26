import { z } from "zod";

import { forbidden } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { isMediaUsedByContent } from "@/lib/cms/media";
import { prisma } from "@/lib/prisma";
import { grantScope } from "@/lib/rbac";

const querySchema = z.object({ q: z.string().trim().max(200).optional() });

export const GET = route({ access: "session", query: querySchema }, async ({ user, query: { q } }) => {
  const scope = grantScope(user, "media:view");
  if (scope === "none") {
    throw forbidden();
  }

  const media = await prisma.media.findMany({
    where: {
      ...(scope === "own" ? { ownerId: user.id } : {}),
      ...(q ? { OR: [{ alt: { contains: q } }, { path: { contains: q } }, { publicUrl: { contains: q } }] } : {}),
    },
    orderBy: { createdAt: "desc" },
  });
  const [posts, pages] = await Promise.all([
    prisma.post.findMany({ select: { coverUrl: true, contentMdx: true } }),
    prisma.page.findMany({ select: { contentMdx: true } }),
  ]);
  const content = {
    postCoverUrls: posts.map((post) => post.coverUrl).filter((coverUrl) => coverUrl !== null),
    postBodies: posts.map((post) => post.contentMdx),
    pageBodies: pages.map((page) => page.contentMdx),
  };

  return { media: media.map((asset) => ({ ...asset, unused: !isMediaUsedByContent(asset, content) })) };
});
