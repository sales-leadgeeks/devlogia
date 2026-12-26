import { route } from "@/lib/api/handler";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/prisma";

export const GET = route({ access: "content:export" }, async ({ user }) => {
  const [posts, pages, comments, media, tags] = await Promise.all([
    prisma.post.findMany({
      include: {
        tags: { include: { tag: true } },
        revisions: { orderBy: { createdAt: "desc" }, take: 10 },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.page.findMany({
      include: { revisions: { orderBy: { createdAt: "desc" }, take: 10 } },
      orderBy: { createdAt: "desc" },
    }),
    prisma.comment.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.media.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.tag.findMany({ orderBy: { name: "asc" } }),
  ]);

  const backupPayload = {
    exportVersion: "1.0.0",
    exportedAt: new Date().toISOString(),
    system: "Devlogia CMS",
    totals: {
      posts: posts.length,
      pages: pages.length,
      comments: comments.length,
      media: media.length,
      tags: tags.length,
    },
    data: {
      posts,
      // Derived legacy `published` keeps the 1.0.0 export shape after the
      // Page/PageRevision `published` -> `status` migration.
      pages: pages.map((page) => ({
        ...page,
        published: page.status === "PUBLISHED",
        revisions: page.revisions.map((revision) => ({
          ...revision,
          published: revision.status === "PUBLISHED",
        })),
      })),
      comments,
      media,
      tags,
    },
  };

  await recordAuditLog({ userId: user.id, action: "content:export", meta: backupPayload.totals });

  const date = backupPayload.exportedAt.slice(0, 10);
  return new Response(JSON.stringify(backupPayload, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="devlogia-backup-${date}.json"`,
    },
  });
});
