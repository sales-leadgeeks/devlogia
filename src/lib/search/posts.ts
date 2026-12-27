import { Prisma } from "@prisma/client";
import { unstable_cache } from "next/cache";

import { DEFAULT_LOCALE, toLocale, type Locale } from "@/i18n/config";
import { publiclyVisible } from "@/lib/cms/visibility";
import { decodeCursor, encodeCursor } from "@/lib/pagination";
import { isSqlite, prisma } from "@/lib/prisma";
import {
  booleanQuery,
  buildVocabulary,
  correctTerms,
  highlight,
  isIndexed,
  normalizeText,
  plainText,
  queryTerms,
  snippet,
  type TextPart,
} from "@/lib/search/text";
import { tagSlug } from "@/lib/utils";

/**
 * Search over published posts.
 *
 * MySQL ranks with its full-text index: matches in the title count more than matches in the text,
 * and a tag that is named like the query counts most. When nothing matches, unknown words are
 * replaced by similar ones from titles, summaries and tags; when still nothing matches, one of the
 * words is enough. SQLite, used for local development only, compares texts directly.
 *
 * Posts are found by their own text and by their translation into the language of the reader.
 */

export type SearchSort = "relevance" | "newest";

export type SearchOptions = {
  readonly query: string;
  readonly tag?: string;
  /** Published in this year. */
  readonly year?: number;
  readonly sort?: SearchSort;
  readonly limit?: number;
  readonly cursor?: string | null;
  /** The language of the reader. */
  readonly locale?: Locale;
};

export type SearchHit = {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly titleParts: readonly TextPart[];
  readonly summary: string | null;
  readonly snippet: readonly TextPart[];
  readonly coverUrl: string | null;
  readonly publishedAt: string | null;
  readonly tags: ReadonlyArray<{ readonly name: string; readonly slug: string }>;
  readonly score: number;
  /** The language of the title and the text. */
  readonly locale: Locale;
};

export type SearchResult = {
  readonly query: string;
  /** Set when a different spelling was searched for. */
  readonly correctedQuery: string | null;
  readonly results: readonly SearchHit[];
  readonly nextCursor: string | null;
};

type Ranked = { readonly id: string; readonly score: number; readonly publishedAt: Date };
type Page = Required<Pick<SearchOptions, "limit" | "sort" | "locale">> & Pick<SearchOptions, "tag" | "year" | "cursor">;

const TITLE_WEIGHT = 3;
const TAG_WEIGHT = 5;
const MAX_LIMIT = 50;

function dateRange(year: number | undefined, now: Date) {
  const start = year ? new Date(Date.UTC(year, 0, 1)) : new Date(0);
  const end = year ? new Date(Math.min(Date.UTC(year + 1, 0, 1), now.getTime() + 1)) : new Date(now.getTime() + 1);
  return { start, end };
}

const MAX_OFFSET = 1000;

/**
 * Where the next page starts. By date that is the last post of the previous page. By relevance it
 * is a position: scores depend on all posts, so they shift whenever one is added, but the order of
 * the results hardly ever does.
 */
function readPosition(page: Page): { readonly offset: number; readonly after: { readonly date: Date; readonly id: string } | null } {
  const decoded = decodeCursor(page.cursor);
  if (decoded && page.sort === "newest") {
    const date = new Date(decoded.sortKey);
    return { offset: 0, after: Number.isNaN(date.getTime()) ? null : { date, id: decoded.id } };
  }
  const offset = Number(decoded?.sortKey);
  return { offset: Number.isInteger(offset) && offset > 0 ? Math.min(offset, MAX_OFFSET) : 0, after: null };
}

function nextCursor(page: Page, last: Ranked) {
  if (page.sort === "newest") {
    return encodeCursor({ id: last.id, sortKey: last.publishedAt.toISOString() });
  }
  const offset = readPosition(page).offset + page.limit;
  return offset < MAX_OFFSET ? encodeCursor({ id: last.id, sortKey: String(offset) }) : null;
}

async function rankInMySql(terms: readonly string[], mode: "all" | "any", page: Page): Promise<Ranked[]> {
  const indexed = terms.filter(isIndexed);
  const others = terms.filter((term) => !isIndexed(term));
  const against = booleanQuery(indexed, mode);
  const { start, end } = dateRange(page.year, new Date());
  const names = [...new Set([...terms, terms.join(" ")].map(tagSlug))];

  // Words the index does not know, such as "Go" or Japanese, are looked up directly.
  const contains = (term: string) => {
    const pattern = `%${term.replace(/[\\%_]/g, "\\$&")}%`;
    return Prisma.sql`(p.title LIKE ${pattern} OR p.summary LIKE ${pattern} OR p.contentMdx LIKE ${pattern})`;
  };
  const isRequired = mode === "all" || indexed.length === 0;
  const direct =
    others.length > 0 && isRequired
      ? Prisma.sql`AND (${Prisma.join(others.map(contains), mode === "all" ? " AND " : " OR ")})`
      : Prisma.empty;
  const textHits = (id: Prisma.Sql, source: Prisma.Sql) =>
    indexed.length > 0
      ? Prisma.sql`
          SELECT ${id} AS id,
            MATCH(p.title) AGAINST (${against} IN BOOLEAN MODE) * ${TITLE_WEIGHT}
              + MATCH(p.title, p.summary, p.contentMdx) AGAINST (${against} IN BOOLEAN MODE) AS score
          FROM ${source} AND MATCH(p.title, p.summary, p.contentMdx) AGAINST (${against} IN BOOLEAN MODE) ${direct}`
      : Prisma.sql`SELECT ${id} AS id, 1 AS score FROM ${source} ${direct}`;

  const { offset, after } = readPosition(page);
  const isNewest = page.sort === "newest";

  const rows = await prisma.$queryRaw<Array<{ id: string; score: unknown; publishedAt: Date }>>`
    SELECT p.id, p.publishedAt, CAST(ROUND(SUM(hits.score), 4) AS DECIMAL(20, 4)) AS score
    FROM (
      ${textHits(Prisma.sql`p.id`, Prisma.sql`Post p WHERE p.status = 'PUBLISHED'`)}
      UNION ALL
      ${textHits(Prisma.sql`p.postId`, Prisma.sql`PostTranslation p WHERE p.status = 'PUBLISHED' AND p.locale = ${page.locale}`)}
      UNION ALL
      SELECT pt.postId AS id, ${TAG_WEIGHT} AS score
      FROM Tag t JOIN PostTag pt ON pt.tagId = t.id
      WHERE t.slug IN (${Prisma.join(names)})
    ) hits
    JOIN Post p ON p.id = hits.id
    ${page.tag ? Prisma.sql`JOIN PostTag ft ON ft.postId = p.id JOIN Tag f ON f.id = ft.tagId AND f.slug = ${page.tag}` : Prisma.empty}
    WHERE p.status = 'PUBLISHED' AND p.publishedAt >= ${start} AND p.publishedAt < ${end}
      ${after ? Prisma.sql`AND (p.publishedAt < ${after.date} OR (p.publishedAt = ${after.date} AND p.id < ${after.id}))` : Prisma.empty}
    GROUP BY p.id, p.publishedAt
    ORDER BY ${isNewest ? Prisma.sql`p.publishedAt DESC, p.id DESC` : Prisma.sql`score DESC, p.id DESC`}
    LIMIT ${page.limit + 1} OFFSET ${offset}`;
  return rows.map(({ id, score, publishedAt }) => ({ id, score: Number(score), publishedAt }));
}

const inText = (term: string) => [{ title: { contains: term } }, { summary: { contains: term } }, { contentMdx: { contains: term } }];

const textSelect = { title: true, summary: true, contentMdx: true, locale: true } as const;

const textSelectFor = (locale: Locale) => ({
  ...textSelect,
  translations: { where: { locale, status: "PUBLISHED" as const }, select: textSelect },
});

type Text = { readonly title: string; readonly summary: string | null; readonly contentMdx: string; readonly locale: string };

/** The text in the language of the reader, if there is one. */
const textFor = (row: Text & { readonly translations: readonly Text[] }, locale: Locale): Text =>
  row.locale === locale ? row : (row.translations[0] ?? row);

/** Good enough for a developer's machine: reads the matching posts and counts the matches. */
async function rankDirectly(terms: readonly string[], mode: "all" | "any", page: Page): Promise<Ranked[]> {
  const { start, end } = dateRange(page.year, new Date());
  const matches = terms.map((term) => ({
    OR: [
      ...inText(term),
      { translations: { some: { locale: page.locale, status: "PUBLISHED" as const, OR: inText(term) } } },
      { tags: { some: { tag: { slug: tagSlug(term) } } } },
    ],
  }));
  const rows = await prisma.post.findMany({
    where: {
      status: "PUBLISHED",
      publishedAt: { gte: start, lt: end },
      ...(page.tag ? { tags: { some: { tag: { slug: page.tag } } } } : {}),
      ...(mode === "all" ? { AND: matches } : { OR: matches }),
    },
    select: { id: true, ...textSelectFor(page.locale), publishedAt: true, tags: { select: { tag: { select: { slug: true } } } } },
    take: 1000,
  });
  const count = (text: string) => highlight(text, terms).filter((part) => part.isMatch).length;
  const names = new Set(terms.map(tagSlug));
  const ranked = rows.map((row) => {
    const text = textFor(row, page.locale);
    return {
      id: row.id,
      publishedAt: row.publishedAt ?? new Date(0),
      score:
        count(text.title) * TITLE_WEIGHT +
        count(`${text.summary ?? ""} ${plainText(text.contentMdx)}`) +
        row.tags.filter(({ tag }) => names.has(tag.slug)).length * TAG_WEIGHT,
    };
  });
  const key = (row: Ranked) => (page.sort === "newest" ? row.publishedAt.getTime() : row.score);
  ranked.sort((a, b) => key(b) - key(a) || (a.id < b.id ? 1 : -1));
  const { offset, after } = readPosition(page);
  const rest = after
    ? ranked.filter((row) => row.publishedAt < after.date || (row.publishedAt.getTime() === after.date.getTime() && row.id < after.id))
    : ranked;
  return rest.slice(offset, offset + page.limit + 1);
}

const rank = (terms: readonly string[], mode: "all" | "any", page: Page) =>
  terms.length === 0 ? Promise.resolve([]) : isSqlite() ? rankDirectly(terms, mode, page) : rankInMySql(terms, mode, page);

/** Words for corrections. They change slowly, and an old list only misses the newest post. */
const loadVocabulary = unstable_cache(
  async () => {
    const newest = { orderBy: { publishedAt: "desc" }, take: 5000, select: { title: true, summary: true } } as const;
    const [posts, translations, tags] = await Promise.all([
      prisma.post.findMany({ where: publiclyVisible(), ...newest }),
      prisma.postTranslation.findMany({ where: { status: "PUBLISHED", post: publiclyVisible() }, ...newest }),
      prisma.tag.findMany({ select: { name: true }, take: 5000 }),
    ]);
    const texts = [...[...posts, ...translations].map(({ title, summary }) => `${title} ${summary ?? ""}`), ...tags.map(({ name }) => name)];
    // The cache stores JSON, so the map travels as a list.
    return [...buildVocabulary(texts)];
  },
  ["search-vocabulary"],
  { revalidate: 600 },
);

async function loadHits(ranked: readonly Ranked[], terms: readonly string[], locale: Locale): Promise<SearchHit[]> {
  const rows = await prisma.post.findMany({
    where: { id: { in: ranked.map(({ id }) => id) } },
    select: {
      id: true,
      slug: true,
      ...textSelectFor(locale),
      coverUrl: true,
      publishedAt: true,
      tags: { select: { tag: { select: { name: true, slug: true } } } },
    },
  });
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ranked.flatMap(({ id, score }) => {
    const row = byId.get(id);
    if (!row) {
      return [];
    }
    const text = textFor(row, locale);
    return [
      {
        id,
        slug: row.slug,
        title: text.title,
        titleParts: highlight(text.title, terms),
        summary: text.summary,
        snippet: snippet(text.contentMdx, terms),
        coverUrl: row.coverUrl,
        publishedAt: row.publishedAt?.toISOString() ?? null,
        tags: row.tags.map(({ tag }) => tag),
        score,
        locale: toLocale(text.locale),
      },
    ];
  });
}

export async function searchPosts(options: SearchOptions): Promise<SearchResult> {
  const query = options.query.trim();
  const page: Page = {
    tag: options.tag || undefined,
    year: options.year,
    cursor: options.cursor,
    sort: options.sort ?? "relevance",
    limit: Math.min(Math.max(options.limit ?? 10, 1), MAX_LIMIT),
    locale: options.locale ?? DEFAULT_LOCALE,
  };
  const original = queryTerms(query);
  let terms = original;
  let ranked = await rank(terms, "all", page);

  if (ranked.length === 0 && original.length > 0) {
    // Pages after the first take the same way, because the first one was found by it.
    const corrected = correctTerms(original, new Map(await loadVocabulary()));
    if (corrected) {
      ranked = await rank(corrected, "all", page);
      terms = ranked.length > 0 ? corrected : original;
    }
    if (ranked.length === 0 && original.length > 1) {
      terms = corrected ?? original;
      ranked = await rank(terms, "any", page);
    }
  }

  const visible = ranked.slice(0, page.limit);
  const last = visible.at(-1);
  const isCorrected = ranked.length > 0 && normalizeText(terms.join(" ")) !== normalizeText(original.join(" "));
  return {
    query,
    correctedQuery: isCorrected ? terms.join(" ") : null,
    results: await loadHits(visible, terms, page.locale),
    nextCursor: ranked.length > page.limit && last ? nextCursor(page, last) : null,
  };
}

/**
 * Posts with any of the words in their title, the best first. Every article asks this when it is
 * rendered, and looking through all texts as well takes ten times as long.
 */
async function rankTitles(terms: readonly string[], limit: number): Promise<Array<Pick<Ranked, "id" | "score">>> {
  if (terms.length === 0) {
    return [];
  }
  if (isSqlite()) {
    return rankDirectly(terms, "any", { limit, sort: "relevance", locale: DEFAULT_LOCALE });
  }
  const indexed = terms.filter(isIndexed);
  const isMatch =
    indexed.length > 0
      ? Prisma.sql`MATCH(p.title) AGAINST (${booleanQuery(indexed, "any")} IN BOOLEAN MODE)`
      : Prisma.sql`(${Prisma.join(terms.map((term) => Prisma.sql`p.title LIKE ${`%${term.replace(/[\\%_]/g, "\\$&")}%`}`), " OR ")})`;
  const rows = await prisma.$queryRaw<Array<{ id: string; score: unknown }>>`
    SELECT p.id, CAST(ROUND(${isMatch}, 4) AS DECIMAL(20, 4)) AS score
    FROM Post p
    WHERE p.status = 'PUBLISHED' AND p.publishedAt <= ${new Date()} AND ${isMatch}
    ORDER BY score DESC, p.id DESC
    LIMIT ${limit}`;
  return rows.map(({ id, score }) => ({ id, score: Number(score) }));
}

/** Posts about the same things: those that share tags, those with the same words in the title, and then in the text. */
export async function findSimilarPosts(postId: string, limit = 3): Promise<Array<{ id: string; score: number }>> {
  const post = await prisma.post.findUnique({
    where: { id: postId },
    select: { title: true, tags: { select: { tagId: true, tag: { select: { name: true } } } } },
  });
  if (!post) {
    return [];
  }

  const scores = new Map<string, number>();
  const add = (id: string, score: number) => id !== postId && scores.set(id, (scores.get(id) ?? 0) + score);

  if (post.tags.length > 0) {
    const shared = await prisma.postTag.groupBy({
      by: ["postId"],
      where: { tagId: { in: post.tags.map(({ tagId }) => tagId) }, postId: { not: postId }, post: publiclyVisible() },
      _count: { _all: true },
      orderBy: { _count: { postId: "desc" } },
      take: 50,
    });
    // One shared tag of one says more than one of ten.
    shared.forEach((row) => add(row.postId, row._count._all / post.tags.length));
  }
  const terms = queryTerms([post.title, ...post.tags.map(({ tag }) => tag.name)].join(" "));
  const addRanked = (ranked: ReadonlyArray<Pick<Ranked, "id" | "score">>) => {
    const best = Math.max(...ranked.filter(({ id }) => id !== postId).map(({ score }) => score), 0);
    ranked.forEach(({ id, score }) => add(id, best > 0 ? score / best : 0));
  };
  addRanked(await rankTitles(terms, 20));
  if (scores.size < limit) {
    // Not many articles are like this one. Then those count as well that only mention the same things.
    addRanked(await rank(terms, "any", { limit: 20, sort: "relevance", locale: DEFAULT_LOCALE }));
  }
  return [...scores]
    .map(([id, score]) => ({ id, score }))
    .sort((a, b) => b.score - a.score || (a.id < b.id ? 1 : -1))
    .slice(0, limit);
}
