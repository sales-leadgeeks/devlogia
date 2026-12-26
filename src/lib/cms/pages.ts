import type { Page } from "@prisma/client";

import { createContentEngine, nextUpdatedAt, type ContentAdapter } from "@/lib/cms/engine";
import { ensureUniqueSlug } from "@/lib/cms/slugs";
import { slugify } from "@/lib/utils";

const CONTENT_COLUMNS = ["title", "slug", "contentMdx"] as const satisfies ReadonlyArray<keyof Page>;

export type PageContent = { title?: string; slug?: string; contentMdx?: string };

function changedColumns(row: Page, input: PageContent): PageContent {
  return Object.fromEntries(
    CONTENT_COLUMNS.flatMap((column) =>
      input[column] !== undefined && input[column] !== row[column] ? [[column, input[column]]] : [],
    ),
  );
}

export const pageAdapter: ContentAdapter<Page, PageContent> = {
  kind: "page",

  find: (tx, id) => tx.page.findUnique({ where: { id } }),

  async create(tx, input, authorId) {
    const title = input.title?.trim() || "Untitled page";
    const baseSlug = slugify(input.slug || title) || `page-${Date.now()}`;
    return tx.page.create({
      data: {
        title,
        slug: await ensureUniqueSlug(tx.page, baseSlug),
        contentMdx: input.contentMdx ?? "",
        status: "DRAFT",
        authorId,
      },
    });
  },

  hasChanges: (row, input) => Object.keys(changedColumns(row, input)).length > 0,

  async compareAndSet(tx, row, input, columns) {
    const changes = input ? changedColumns(row, input) : {};
    if (changes.slug !== undefined) {
      changes.slug = await ensureUniqueSlug(tx.page, slugify(changes.slug) || `page-${row.id.slice(-8)}`, row.id);
    }
    const { count } = await tx.page.updateMany({
      where: { id: row.id, updatedAt: row.updatedAt },
      data: { ...changes, ...columns, updatedAt: nextUpdatedAt(row.updatedAt) },
    });
    return count === 1;
  },

  async snapshot(tx, page, userId, reason) {
    await tx.pageRevision.create({
      data: {
        pageId: page.id,
        userId,
        reason,
        title: page.title,
        slug: page.slug,
        contentMdx: page.contentMdx,
        status: page.status,
        publishedAt: page.publishedAt,
      },
    });
  },

  async loadRevision(tx, id, revisionId) {
    return tx.pageRevision.findFirst({
      where: { id: revisionId, pageId: id },
      select: { title: true, slug: true, contentMdx: true },
    });
  },

  async remove(tx, id) {
    await tx.pageRevision.deleteMany({ where: { pageId: id } });
    await tx.page.delete({ where: { id } });
  },

  publicPath: (slug) => `/${slug}`,
};

export const pages = createContentEngine(pageAdapter);
