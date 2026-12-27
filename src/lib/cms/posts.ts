import type { Prisma } from "@prisma/client";

import type { Locale } from "@/i18n/config";
import { conflict } from "@/lib/api/errors";
import { createContentEngine, nextUpdatedAt, type ContentAdapter, type RevisionReason, type Tx } from "@/lib/cms/engine";
import { ensureUniqueSlug } from "@/lib/cms/slugs";
import { countWords } from "@/lib/markdown/words";
import { announceIfWanted } from "@/lib/newsletter/announce";
import { slugify, tagSlug } from "@/lib/utils";

const include = {
  tags: { include: { tag: true }, orderBy: { tag: { name: "asc" } } },
  series: { select: { slug: true, title: true } },
} satisfies Prisma.PostInclude;

export type PostRow = Prisma.PostGetPayload<{ include: typeof include }>;

const CONTENT_COLUMNS = [
  "title",
  "slug",
  "summary",
  "contentMdx",
  "coverUrl",
  "seoTitle",
  "seoDescription",
  "canonicalUrl",
  "ogImageUrl",
] as const satisfies ReadonlyArray<keyof PostRow>;

/** Only the fields that are present are written. */
export type PostContent = {
  title?: string;
  slug?: string;
  summary?: string | null;
  contentMdx?: string;
  coverUrl?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  canonicalUrl?: string | null;
  ogImageUrl?: string | null;
  locale?: Locale;
  tags?: readonly string[];
  /** Null takes the post out of its series. An unknown title starts a new one. */
  series?: { readonly title: string; readonly position?: number | null } | null;
};

/** One entry per tag, however it was typed. The first spelling wins. */
function normalizeTags(tags: readonly string[]) {
  const bySlug = new Map<string, string>();
  for (const name of tags.map((tag) => tag.trim()).filter(Boolean)) {
    const slug = tagSlug(name);
    if (!bySlug.has(slug)) {
      bySlug.set(slug, name);
    }
  }
  return [...bySlug].map(([slug, name]) => ({ slug, name }));
}

/**
 * The tag with this name, or a new one. An address alone does not make two tags the same: "C++" may
 * have the address "c" from the time when signs were dropped, and "C" is still something else.
 */
async function findOrCreateTag(tx: Tx, slug: string, name: string) {
  const known =
    (await tx.tag.findUnique({ where: { name } })) ?? (await tx.tag.findUnique({ where: { slug } }).then((tag) => (tag && tagSlug(tag.name) === slug ? tag : null)));
  if (known) {
    return known.id;
  }
  const free = await ensureUniqueSlug(tx.tag, slug);
  return (await tx.tag.upsert({ where: { slug: free }, update: {}, create: { slug: free, name }, select: { id: true } })).id;
}

async function replaceTags(tx: Tx, postId: string, tags: readonly string[]) {
  const ids: string[] = [];
  for (const { slug, name } of normalizeTags(tags)) {
    ids.push(await findOrCreateTag(tx, slug, name));
  }
  await tx.postTag.deleteMany({ where: { postId, tagId: { notIn: ids } } });
  const existing = await tx.postTag.findMany({ where: { postId }, select: { tagId: true } });
  const known = new Set(existing.map(({ tagId }) => tagId));
  const missing = ids.filter((tagId) => !known.has(tagId));
  if (missing.length > 0) {
    await tx.postTag.createMany({ data: missing.map((tagId) => ({ postId, tagId })) });
  }
}

function changedColumns(row: PostRow, input: PostContent) {
  return Object.fromEntries(
    CONTENT_COLUMNS.flatMap((column) => {
      const value = input[column];
      return value !== undefined && value !== row[column] ? [[column, value]] : [];
    }),
  ) as Partial<Pick<PostRow, (typeof CONTENT_COLUMNS)[number]>>;
}

function hasNewTags(row: PostRow, tags: readonly string[] | undefined) {
  if (!tags) {
    return false;
  }
  const next = normalizeTags(tags).map(({ slug }) => slug).sort();
  const current = row.tags.map(({ tag }) => tagSlug(tag.name)).sort();
  return next.join() !== current.join();
}

const seriesSlug = (title: string) => tagSlug(title).slice(0, 180);

function hasNewSeries(row: PostRow, series: PostContent["series"]) {
  if (series === undefined) {
    return false;
  }
  if (series === null) {
    return row.seriesId !== null;
  }
  return !row.series || seriesSlug(row.series.title) !== seriesSlug(series.title) || (series.position ?? null) !== row.seriesPosition;
}

/** By title first: the address of a series can be changed on its own. Then like tags. */
async function findOrCreateSeries(tx: Tx, slug: string, title: string) {
  const known =
    (await tx.series.findFirst({ where: { title }, orderBy: { createdAt: "asc" } })) ??
    (await tx.series.findUnique({ where: { slug } }).then((series) => (series && seriesSlug(series.title) === slug ? series : null)));
  if (known) {
    return known.id;
  }
  const free = await ensureUniqueSlug(tx.series, slug);
  return (await tx.series.upsert({ where: { slug: free }, update: {}, create: { slug: free, title }, select: { id: true } })).id;
}

async function seriesColumns(tx: Tx, series: PostContent["series"]) {
  if (series === undefined) {
    return {};
  }
  if (series === null) {
    return { seriesId: null, seriesPosition: null };
  }
  const slug = seriesSlug(series.title);
  const id = await findOrCreateSeries(tx, slug, series.title.trim());
  return { seriesId: id, seriesPosition: series.position ?? null };
}

const hasNewLocale = (row: PostRow, locale: PostContent["locale"]) => locale !== undefined && locale !== row.locale;

/** A text and its translation cannot be in the same language. */
async function localeColumn(tx: Tx, row: PostRow, locale: PostContent["locale"]) {
  if (!hasNewLocale(row, locale)) {
    return {};
  }
  if (await tx.postTranslation.findFirst({ where: { postId: row.id, locale }, select: { id: true } })) {
    throw conflict("There is a translation into this language already. Delete it before you change the language of the post.");
  }
  return { locale };
}

/** How long consecutive autosaves by the same person update one revision instead of adding more. */
const AUTOSAVE_WINDOW_MS = 5 * 60_000;

async function snapshotPost(tx: Tx, post: PostRow, userId: string | null, reason: RevisionReason) {
  const data = {
    postId: post.id,
    userId,
    reason,
    ...Object.fromEntries(CONTENT_COLUMNS.map((column) => [column, post[column]])),
    status: post.status,
    publishedAt: post.publishedAt,
  } as Prisma.PostRevisionUncheckedCreateInput;

  if (reason === "autosave") {
    const latest = await tx.postRevision.findFirst({
      where: { postId: post.id },
      orderBy: { createdAt: "desc" },
      select: { id: true, reason: true, userId: true, createdAt: true },
    });
    const canReuse =
      latest?.reason === "autosave" &&
      latest.userId === userId &&
      Date.now() - latest.createdAt.getTime() < AUTOSAVE_WINDOW_MS;
    if (canReuse) {
      await tx.postRevision.update({ where: { id: latest.id }, data });
      return;
    }
  }
  await tx.postRevision.create({ data });
}

export const postAdapter: ContentAdapter<PostRow, PostContent> = {
  kind: "post",

  find: (tx, id) => tx.post.findUnique({ where: { id }, include }),

  async create(tx, { series, ...input }, authorId) {
    const title = input.title?.trim() || "Untitled draft";
    const baseSlug = slugify(input.slug || title) || `untitled-${Date.now()}`;
    const post = await tx.post.create({
      data: {
        ...input,
        title,
        slug: await ensureUniqueSlug(tx.post, baseSlug),
        contentMdx: input.contentMdx ?? "",
        wordCount: countWords(input.contentMdx ?? ""),
        ...(await seriesColumns(tx, series)),
        status: "DRAFT",
        authorId,
        tags: undefined,
      },
    });
    if (input.tags?.length) {
      await replaceTags(tx, post.id, input.tags);
    }
    return tx.post.findUniqueOrThrow({ where: { id: post.id }, include });
  },

  hasChanges: (row, input) =>
    Object.keys(changedColumns(row, input)).length > 0 ||
    hasNewTags(row, input.tags) ||
    hasNewSeries(row, input.series) ||
    hasNewLocale(row, input.locale),

  async compareAndSet(tx, row, input, columns) {
    const changes = input ? changedColumns(row, input) : {};
    if (changes.slug !== undefined) {
      changes.slug = await ensureUniqueSlug(tx.post, slugify(changes.slug) || `post-${row.id.slice(-8)}`, row.id);
    }
    const { count } = await tx.post.updateMany({
      where: { id: row.id, updatedAt: row.updatedAt },
      data: {
        ...changes,
        ...(changes.contentMdx === undefined ? {} : { wordCount: countWords(changes.contentMdx) }),
        ...(await seriesColumns(tx, input?.series)),
        ...(await localeColumn(tx, row, input?.locale)),
        ...columns,
        updatedAt: nextUpdatedAt(row.updatedAt),
      },
    });
    if (count === 0) {
      return false;
    }
    if (input?.tags) {
      await replaceTags(tx, row.id, input.tags);
    }
    return true;
  },

  snapshot: snapshotPost,

  async loadRevision(tx, id, revisionId) {
    const revision = await tx.postRevision.findFirst({ where: { id: revisionId, postId: id } });
    return (
      revision &&
      (Object.fromEntries(CONTENT_COLUMNS.map((column) => [column, revision[column]])) as Partial<PostContent>)
    );
  },

  async remove(tx, id) {
    // Rows that only exist for this post. Usage and audit rows survive without the reference.
    await tx.recommendation.deleteMany({ where: { OR: [{ sourcePostId: id }, { targetPostId: id }] } });
    await tx.recommendationSnapshot.deleteMany({ where: { embedding: { is: { postId: id } } } });
    await tx.embedding.deleteMany({ where: { postId: id } });
    await tx.postTopic.deleteMany({ where: { postId: id } });
    await tx.headlineVariant.deleteMany({ where: { postId: id } });
    await tx.aIUsage.updateMany({ where: { postId: id }, data: { postId: null } });
    await tx.aIAuditLog.updateMany({ where: { postId: id }, data: { postId: null } });
    await tx.userContentAffinity.deleteMany({ where: { contentVector: { is: { postId: id } } } });
    await tx.contentVector.deleteMany({ where: { postId: id } });
    await tx.federationIndex.deleteMany({ where: { postId: id } });
    await tx.postTag.deleteMany({ where: { postId: id } });
    await tx.postRevision.deleteMany({ where: { postId: id } });
    await tx.post.delete({ where: { id } });
  },

  onPublished: (tx, row, before) => announceIfWanted(tx, row, before?.status === "SCHEDULED"),

  publicPath: (slug) => `/blog/${slug}`,
};

export const posts = createContentEngine(postAdapter);
