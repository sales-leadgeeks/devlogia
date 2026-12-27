import { Prisma, type Media } from "@prisma/client";

import { findPage } from "@/lib/pagination";
import { isSqlite, prisma } from "@/lib/prisma";
import { isIndexed } from "@/lib/search/text";

type Asset = Pick<Media, "id" | "path" | "publicUrl">;

/**
 * A word of the file name that is long enough to be unusual, for the full-text index. Names given by
 * the storage are random, so a post that contains such a word almost certainly shows the file.
 */
function unusualWord(path: string) {
  const name = path.split("/").at(-1)?.replace(/\.[a-z0-9]+$/i, "") ?? "";
  const longest = name.split(/[^\p{L}\p{N}]+/u).reduce((best, word) => (word.length > best.length ? word : best), "");
  return longest.length >= 8 && isIndexed(longest) ? longest : null;
}

/** Texts of posts and translations that may contain one of the files. */
async function findTexts(assets: readonly Asset[]) {
  const words = isSqlite() ? [] : assets.flatMap(({ path }) => unusualWord(path) ?? []);
  const others = isSqlite() ? assets : assets.filter(({ path }) => !unusualWord(path));
  const search = Prisma.sql`AGAINST (${words.join(" ")} IN BOOLEAN MODE)`;
  const inText = { where: { OR: others.map(({ path }) => ({ contentMdx: { contains: path } })) }, select: { contentMdx: true } };
  type Text = { contentMdx: string };
  const found = await Promise.all([
    ...(words.length > 0
      ? [
          prisma.$queryRaw<Text[]>(Prisma.sql`SELECT contentMdx FROM Post WHERE MATCH(title, summary, contentMdx) ${search}`),
          prisma.$queryRaw<Text[]>(Prisma.sql`SELECT contentMdx FROM PostTranslation WHERE MATCH(title, summary, contentMdx) ${search}`),
        ]
      : []),
    ...(others.length > 0 ? [prisma.post.findMany(inText), prisma.postTranslation.findMany(inText)] : []),
  ]);
  return found.flat().map(({ contentMdx }) => contentMdx);
}

/** The files that a post, page or profile shows, out of the given ones. */
export async function findUsedMedia(assets: readonly Asset[]): Promise<Set<string>> {
  if (assets.length === 0) {
    return new Set();
  }
  const urls = { in: assets.map(({ publicUrl }) => publicUrl) };
  const [texts, pages, posts, users] = await Promise.all([
    findTexts(assets),
    prisma.page.findMany({ where: { OR: assets.map(({ path }) => ({ contentMdx: { contains: path } })) }, select: { contentMdx: true } }),
    prisma.post.findMany({ where: { OR: [{ coverUrl: urls }, { ogImageUrl: urls }] }, select: { coverUrl: true, ogImageUrl: true } }),
    prisma.user.findMany({ where: { avatarUrl: urls }, select: { avatarUrl: true } }),
  ]);
  const shown = new Set([...posts.flatMap((post) => [post.coverUrl, post.ogImageUrl]), ...users.map((user) => user.avatarUrl)]);
  const bodies = [...texts, ...pages.map(({ contentMdx }) => contentMdx)];
  return new Set(
    assets
      .filter(({ path, publicUrl }) => shown.has(publicUrl) || bodies.some((body) => body.includes(path) || body.includes(publicUrl)))
      .map(({ id }) => id),
  );
}

type ListOptions = {
  readonly search?: string;
  readonly ownerId?: string;
  readonly isImage?: boolean;
  readonly cursor?: string | null;
  readonly limit: number;
};

/** Files, the newest first, each with whether something shows it. */
export async function listMedia({ search, ownerId, isImage, cursor, limit }: ListOptions) {
  const filter: Prisma.MediaWhereInput = {
    ...(ownerId ? { ownerId } : {}),
    ...(isImage ? { mimeType: { startsWith: "image/" } } : {}),
    ...(search
      ? { OR: [{ alt: { contains: search } }, { path: { contains: search } }, { mimeType: { contains: search } }] }
      : {}),
  };
  const { items, nextCursor } = await findPage({
    cursor,
    limit,
    sortBy: "createdAt",
    find: ({ where, ...page }) => prisma.media.findMany({ ...page, where: { AND: [where, filter] } }),
  });
  const used = await findUsedMedia(items);
  return { media: items.map((asset) => ({ ...asset, unused: !used.has(asset.id) })), nextCursor };
}
