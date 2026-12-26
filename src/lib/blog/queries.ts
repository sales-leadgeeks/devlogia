import type { Prisma } from "@prisma/client";
import { unstable_cache } from "next/cache";

import { toLocale, type Locale } from "@/i18n/config";
import { CONTENT_TAG } from "@/lib/cms/cache-tag";
import { publiclyVisible, publiclyVisibleBetween } from "@/lib/cms/visibility";
import { countWords } from "@/lib/markdown/words";
import { isDatabaseEnabled, prisma } from "@/lib/prisma";
import { findSimilarPosts } from "@/lib/search/posts";

/**
 * Everything the public blog reads. Results are cached under one tag, which `applyContentEffects`
 * clears after every publish, unpublish and edit of something live, so pages stay static and are
 * still never out of date. The time limit covers changes nobody announces, such as a renamed author.
 *
 * Only plain values leave this module: cached results travel through JSON, and columns that readers
 * must not see, such as email addresses, are never selected.
 *
 * Every function takes the language of the reader. A post has the text of its approved translation
 * when there is one, and its own text otherwise; `locale` says which one it is.
 */
const CACHE = { tags: [CONTENT_TAG], revalidate: 300 };
export const POSTS_PER_PAGE = 10;
const WORDS_PER_MINUTE = 200;

export type Cover = {
  readonly url: string;
  readonly width: number | null;
  readonly height: number | null;
  readonly blurDataUrl: string | null;
};
export type TagLink = { readonly name: string; readonly slug: string };
export type AuthorLink = { readonly name: string | null; readonly slug: string | null };

export type PostCard = {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly summary: string | null;
  readonly publishedAt: string;
  readonly minutes: number;
  readonly cover: Cover | null;
  readonly tags: readonly TagLink[];
  readonly author: AuthorLink;
  /** The language of the title and the summary. */
  readonly locale: Locale;
};

export type PostPage = { readonly posts: readonly PostCard[]; readonly total: number; readonly pageCount: number };

const translated = { status: "PUBLISHED" } as const satisfies Prisma.PostTranslationWhereInput;

const cardSelect = (locale: Locale) => ({
  id: true,
  slug: true,
  title: true,
  summary: true,
  coverUrl: true,
  publishedAt: true,
  wordCount: true,
  tags: { select: { tag: { select: { name: true, slug: true } } }, orderBy: { tag: { name: "asc" } } },
  author: { select: { name: true, slug: true } },
  locale: true,
  translations: { where: { locale, ...translated }, select: { locale: true, title: true, summary: true, wordCount: true } },
}) satisfies Prisma.PostSelect;

type CardRow = Prisma.PostGetPayload<{ select: ReturnType<typeof cardSelect> }>;

/** The text for a reader: the translation when it is in another language than the post, or the post itself. */
function textFor<Text extends { locale: string }>(post: Text, translations: readonly Text[], locale: Locale): Text {
  return post.locale === locale ? post : (translations.find((translation) => translation.locale === locale) ?? post);
}

/** Size and preview of images from the library. Images from elsewhere are not known. */
export async function loadImages(urls: ReadonlyArray<string | null>) {
  const wanted = [...new Set(urls.filter((url): url is string => Boolean(url)))];
  const media =
    wanted.length > 0
      ? await prisma.media.findMany({
          where: { publicUrl: { in: wanted } },
          select: { publicUrl: true, width: true, height: true, blurDataUrl: true },
        })
      : [];
  const known = new Map(media.map(({ publicUrl, ...image }) => [publicUrl, image]));
  return new Map<string, Cover>(
    wanted.map((url) => [url, { url, ...(known.get(url) ?? { width: null, height: null, blurDataUrl: null }) }]),
  );
}

const minutesOf = (wordCount: number) => Math.max(1, Math.ceil(wordCount / WORDS_PER_MINUTE));

async function toCards(rows: readonly CardRow[], locale: Locale): Promise<PostCard[]> {
  const covers = await loadImages(rows.map((row) => row.coverUrl));
  return rows.map((row) => {
    const { title, summary, wordCount } = row;
    const text = textFor({ title, summary, wordCount, locale: row.locale }, row.translations, locale);
    return {
      id: row.id,
      slug: row.slug,
      title: text.title,
      summary: text.summary,
      publishedAt: (row.publishedAt ?? new Date(0)).toISOString(),
      minutes: minutesOf(text.wordCount),
      cover: row.coverUrl ? (covers.get(row.coverUrl) ?? null) : null,
      tags: row.tags.map(({ tag }) => tag),
      author: row.author,
      locale: toLocale(text.locale),
    };
  });
}

export type PostFilter = {
  readonly tag?: string;
  readonly author?: string;
  /** A calendar month in UTC. */
  readonly month?: { readonly year: number; readonly month: number };
};

export const listPosts = unstable_cache(
  async (filter: PostFilter, page: number, locale: Locale, perPage: number = POSTS_PER_PAGE): Promise<PostPage> => {
    if (!isDatabaseEnabled) {
      return { posts: [], total: 0, pageCount: 0 };
    }
    const { month } = filter;
    const where: Prisma.PostWhereInput = {
      ...(month
        ? publiclyVisibleBetween(new Date(Date.UTC(month.year, month.month - 1, 1)), new Date(Date.UTC(month.year, month.month, 1)))
        : publiclyVisible()),
      ...(filter.tag ? { tags: { some: { tag: { slug: filter.tag } } } } : {}),
      ...(filter.author ? { author: { slug: filter.author } } : {}),
    };
    const [rows, total] = await Promise.all([
      prisma.post.findMany({
        where,
        orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * perPage,
        take: perPage,
        select: cardSelect(locale),
      }),
      prisma.post.count({ where }),
    ]);
    return { posts: await toCards(rows, locale), total, pageCount: Math.ceil(total / perPage) };
  },
  ["blog-posts"],
  CACHE,
);

export const listTags = unstable_cache(
  async (): Promise<Array<TagLink & { readonly count: number }>> => {
    if (!isDatabaseEnabled) {
      return [];
    }
    const tags = await prisma.tag.findMany({
      select: { name: true, slug: true, _count: { select: { posts: { where: { post: publiclyVisible() } } } } },
      orderBy: { name: "asc" },
    });
    return tags.flatMap(({ _count, ...tag }) => (_count.posts > 0 ? [{ ...tag, count: _count.posts }] : []));
  },
  ["blog-tags"],
  CACHE,
);

export type ArchiveMonth = { readonly year: number; readonly month: number; readonly count: number };

/** Months with posts, newest first. */
export const listArchiveMonths = unstable_cache(
  async (): Promise<ArchiveMonth[]> => {
    if (!isDatabaseEnabled) {
      return [];
    }
    const rows = await prisma.post.findMany({
      where: publiclyVisible(),
      select: { publishedAt: true },
      orderBy: { publishedAt: "desc" },
    });
    const months = new Map<string, { year: number; month: number; count: number }>();
    for (const { publishedAt } of rows) {
      if (publishedAt) {
        const [year, month] = [publishedAt.getUTCFullYear(), publishedAt.getUTCMonth() + 1];
        const key = `${year}-${month}`;
        months.set(key, { year, month, count: (months.get(key)?.count ?? 0) + 1 });
      }
    }
    return [...months.values()];
  },
  ["blog-archive"],
  CACHE,
);

export type SeriesPart = { readonly slug: string; readonly title: string; readonly part: number };

export type PublicPost = PostCard & {
  readonly contentMdx: string;
  readonly updatedAt: string;
  readonly seoTitle: string | null;
  readonly seoDescription: string | null;
  readonly canonicalUrl: string | null;
  readonly ogImageUrl: string | null;
  readonly authorBio: string | null;
  readonly authorAvatarUrl: string | null;
  readonly series: { readonly slug: string; readonly title: string; readonly parts: readonly SeriesPart[] } | null;
  readonly images: ReadonlyArray<Cover>;
  /** The languages it can be read in, the original first. */
  readonly locales: readonly Locale[];
};

/** The order of a series: by part number, then by date for posts without one. */
const seriesOrder = [{ seriesPosition: { sort: "asc", nulls: "last" } }, { publishedAt: "asc" }] as const;
const IMAGE_URLS = /!\[[^\]]*\]\(([^)\s]+)[^)]*\)|<img[^>]+src="([^"]+)"/g;

/** Size and preview of the images within a text. */
async function loadInlineImages(markdown: string) {
  const urls = [...markdown.matchAll(IMAGE_URLS)].map(([, inMarkdown, inHtml]) => inMarkdown ?? inHtml);
  return [...(await loadImages(urls)).values()];
}

const fullText = { locale: true, title: true, summary: true, contentMdx: true, seoTitle: true, seoDescription: true, updatedAt: true } as const;

export const getPost = unstable_cache(
  async (slug: string, locale: Locale): Promise<PublicPost | null> => {
    if (!isDatabaseEnabled) {
      return null;
    }
    const row = await prisma.post.findFirst({
      where: { slug, ...publiclyVisible() },
      select: {
        ...cardSelect(locale),
        ...fullText,
        translations: { where: translated, select: { ...fullText, wordCount: true }, orderBy: { locale: "asc" } },
        canonicalUrl: true,
        ogImageUrl: true,
        author: { select: { name: true, slug: true, bio: true, avatarUrl: true } },
        series: { select: { id: true, slug: true, title: true } },
      },
    });
    if (!row) {
      return null;
    }

    const parts = row.series
      ? await prisma.post.findMany({
          where: { seriesId: row.series.id, ...publiclyVisible() },
          orderBy: sortableSeries(),
          select: cardSelect(locale),
        })
      : [];
    const [card] = await toCards([row], locale);
    const text = textFor<Pick<typeof row, keyof typeof fullText>>(row, row.translations, locale);
    return {
      ...card,
      // Exact, also for posts that were saved before words were counted.
      minutes: minutesOf(countWords(text.contentMdx)),
      contentMdx: text.contentMdx,
      updatedAt: text.updatedAt.toISOString(),
      seoTitle: text.seoTitle,
      seoDescription: text.seoDescription,
      canonicalUrl: row.canonicalUrl,
      ogImageUrl: row.ogImageUrl,
      author: { name: row.author.name, slug: row.author.slug },
      authorBio: row.author.bio,
      authorAvatarUrl: row.author.avatarUrl,
      series: row.series
        ? {
            slug: row.series.slug,
            title: row.series.title,
            parts: parts.map((part, index) => ({
              slug: part.slug,
              title: textFor<{ locale: string; title: string }>(part, part.translations, locale).title,
              part: index + 1,
            })),
          }
        : null,
      images: await loadInlineImages(text.contentMdx),
      locales: [...new Set([row.locale, ...row.translations.map((translation) => translation.locale)].map(toLocale))],
    };
  },
  ["blog-post"],
  CACHE,
);

const sortableSeries = () => [...seriesOrder] as Prisma.PostOrderByWithRelationInput[];

/** Up to `limit` posts about the same things. */
export const listRelatedPosts = unstable_cache(
  async (postId: string, limit: number, locale: Locale): Promise<PostCard[]> => {
    if (!isDatabaseEnabled) {
      return [];
    }
    const similar = await findSimilarPosts(postId, limit);
    const rows = await prisma.post.findMany({ where: { id: { in: similar.map(({ id }) => id) } }, select: cardSelect(locale) });
    const cards = new Map((await toCards(rows, locale)).map((card) => [card.id, card]));
    return similar.flatMap(({ id }) => cards.get(id) ?? []);
  },
  ["blog-related"],
  CACHE,
);

export type SeriesCard = { readonly slug: string; readonly title: string; readonly description: string | null; readonly count: number };

export const listSeries = unstable_cache(
  async (): Promise<SeriesCard[]> => {
    if (!isDatabaseEnabled) {
      return [];
    }
    const rows = await prisma.series.findMany({
      select: { slug: true, title: true, description: true, _count: { select: { posts: { where: publiclyVisible() } } } },
      orderBy: { updatedAt: "desc" },
    });
    return rows.flatMap(({ _count, ...series }) => (_count.posts > 0 ? [{ ...series, count: _count.posts }] : []));
  },
  ["blog-series-list"],
  CACHE,
);

export const getSeries = unstable_cache(
  async (slug: string, locale: Locale): Promise<(SeriesCard & { readonly posts: readonly PostCard[] }) | null> => {
    if (!isDatabaseEnabled) {
      return null;
    }
    const series = await prisma.series.findUnique({ where: { slug }, select: { id: true, slug: true, title: true, description: true } });
    const rows = series
      ? await prisma.post.findMany({
          where: { seriesId: series.id, ...publiclyVisible() },
          orderBy: sortableSeries(),
          select: cardSelect(locale),
        })
      : [];
    if (!series || rows.length === 0) {
      return null;
    }
    const { title, description } = series;
    return { slug, title, description, count: rows.length, posts: await toCards(rows, locale) };
  },
  ["blog-series"],
  CACHE,
);

export type PublicAuthor = {
  readonly name: string;
  readonly slug: string;
  readonly bio: string | null;
  readonly avatarUrl: string | null;
  readonly websiteUrl: string | null;
};

/** An author with a public page: they chose an address for it and have something published. */
export const getAuthor = unstable_cache(
  async (slug: string): Promise<PublicAuthor | null> => {
    if (!isDatabaseEnabled) {
      return null;
    }
    const author = await prisma.user.findFirst({
      where: { slug, name: { not: null }, posts: { some: publiclyVisible() } },
      select: { name: true, slug: true, bio: true, avatarUrl: true, websiteUrl: true },
    });
    return author?.name && author.slug ? { ...author, name: author.name, slug: author.slug } : null;
  },
  ["blog-author"],
  CACHE,
);

export type PublicPage = {
  readonly slug: string;
  readonly title: string;
  readonly contentMdx: string;
  readonly updatedAt: string;
  readonly images: ReadonlyArray<Cover>;
};

/** Standalone pages such as "About". */
export const getPage = unstable_cache(
  async (slug: string): Promise<PublicPage | null> => {
    const page = isDatabaseEnabled
      ? await prisma.page.findFirst({
          where: { slug, ...publiclyVisible() },
          select: { slug: true, title: true, contentMdx: true, updatedAt: true },
        })
      : null;
    return page && { ...page, updatedAt: page.updatedAt.toISOString(), images: await loadInlineImages(page.contentMdx) };
  },
  ["blog-page"],
  CACHE,
);
