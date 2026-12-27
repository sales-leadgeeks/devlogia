import { toStream, writeTables, type Tables } from "@/lib/export/tables";
import { prisma } from "@/lib/prisma";

const withRevisions = { revisions: { orderBy: { createdAt: "desc" }, take: 10 } } as const;

/** `published` is what the first version of this format had before pages got a status. */
const withPublished = <Item extends { readonly status: string }>(item: Item) => ({ ...item, published: item.status === "PUBLISHED" });

const TABLES: Tables = {
  posts: (page) => prisma.post.findMany({ ...page, include: { tags: { include: { tag: true } }, translations: true, ...withRevisions } }),
  pages: async (page) =>
    (await prisma.page.findMany({ ...page, include: withRevisions })).map((row) => ({ ...withPublished(row), revisions: row.revisions.map(withPublished) })),
  comments: (page) => prisma.comment.findMany(page),
  media: (page) => prisma.media.findMany(page),
  tags: (page) => prisma.tag.findMany(page),
  series: (page) => prisma.series.findMany(page),
};

/** Every column of the content. */
export const exportJson = () =>
  toStream(writeTables({ exportVersion: "1.0.0", exportedAt: new Date().toISOString(), system: "Devlogia CMS" }, TABLES));
