import { describe, expect, test } from "vitest";

import { searchPosts } from "@/lib/search/posts";
import { getAuthor, getPost, getSeries, listArchiveMonths, listPosts, listRelatedPosts, listSeries, listTags } from "@/lib/blog/queries";

import { createPost, createUser, prisma, unique } from "./helpers/fixtures";

const DAY = 86_400_000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY);

async function createTag() {
  const slug = unique("tag");
  return prisma.tag.create({ data: { name: `Tag ${slug}`, slug } });
}

const tagged = (tagId: string) => ({ tags: { create: { tagId } } }) as object;

describe("lists of posts", () => {
  test("contain published posts only, newest first, page by page", async () => {
    const author = await createUser("writer");
    const tag = await createTag();
    const posts = [];
    for (const days of [3, 1, 2]) {
      posts.push(await createPost(author, { status: "PUBLISHED", publishedAt: daysAgo(days), ...tagged(tag.id) }));
    }
    await createPost(author, tagged(tag.id));
    await createPost(author, { status: "PUBLISHED", publishedAt: daysAgo(-1), ...tagged(tag.id) });

    const first = await listPosts({ tag: tag.slug }, 1, "en", 2);
    expect(first).toMatchObject({ total: 3, pageCount: 2 });
    expect(first.posts.map(({ id }) => id)).toEqual([posts[1].id, posts[2].id]);
    expect((await listPosts({ tag: tag.slug }, 2, "en", 2)).posts.map(({ id }) => id)).toEqual([posts[0].id]);
    expect((await listTags()).find(({ slug }) => slug === tag.slug)?.count).toBe(3);
  });

  test("count and list posts by the month in UTC", async () => {
    const author = await createUser("writer");
    const inside = await createPost(author, { status: "PUBLISHED", publishedAt: new Date("1999-02-28T23:59:59.500Z") });
    const outside = await createPost(author, { status: "PUBLISHED", publishedAt: new Date("1999-03-01T00:00:00.000Z") });

    const ids = (await listPosts({ month: { year: 1999, month: 2 } }, 1, "en", 200)).posts.map(({ id }) => id);
    expect(ids).toContain(inside.id);
    expect(ids).not.toContain(outside.id);
    expect((await listArchiveMonths()).some(({ year, month }) => year === 1999 && month === 2)).toBe(true);
  });

  test("know the size and preview of covers from the library", async () => {
    const author = await createUser("writer");
    const tag = await createTag();
    const url = `/uploads/${unique("cover")}.png`;
    await prisma.media.create({
      data: { path: url, publicUrl: url, mimeType: "image/png", sizeBytes: 1, checksum: "0".repeat(64), width: 800, height: 400, blurDataUrl: "data:x" },
    });
    await createPost(author, { status: "PUBLISHED", publishedAt: daysAgo(1), coverUrl: url, ...tagged(tag.id) });
    await createPost(author, { status: "PUBLISHED", publishedAt: daysAgo(2), coverUrl: "https://example.com/a.png", ...tagged(tag.id) });

    const covers = (await listPosts({ tag: tag.slug }, 1, "en")).posts.map(({ cover }) => cover);
    expect(covers).toEqual([
      { url, width: 800, height: 400, blurDataUrl: "data:x" },
      { url: "https://example.com/a.png", width: null, height: null, blurDataUrl: null },
    ]);
  });
});

describe("a post", () => {
  test("never carries the email address of its author", async () => {
    const author = await createUser("writer", { name: "Ann Author" });
    const post = await createPost(author, { status: "PUBLISHED", publishedAt: daysAgo(1) });

    const found = await getPost(post.slug, "en");
    expect(found).toMatchObject({ title: post.title, author: { name: "Ann Author", slug: null } });
    expect(JSON.stringify([found, await listPosts({}, 1, "en", 50)])).not.toContain(author.email);
  });

  test("is not found while it is a draft, scheduled or waiting for its date", async () => {
    const author = await createUser("writer");
    const drafts = [
      await createPost(author),
      await createPost(author, { status: "SCHEDULED", publishedAt: daysAgo(-1) }),
      await createPost(author, { status: "PUBLISHED", publishedAt: daysAgo(-1) }),
    ];
    for (const { slug } of drafts) {
      expect(await getPost(slug, "en")).toBeNull();
    }
  });

  test("knows its place in a series, without parts nobody can read yet", async () => {
    const author = await createUser("writer");
    const slug = unique("series");
    const series = await prisma.series.create({ data: { slug, title: "How it works" } });
    const part = (seriesPosition: number | null, days: number, status: "PUBLISHED" | "DRAFT" = "PUBLISHED") =>
      createPost(author, { seriesId: series.id, seriesPosition, status, publishedAt: status === "DRAFT" ? null : daysAgo(days) });
    const [second, last, , first] = [await part(2, 9), await part(null, 1), await part(3, 1, "DRAFT"), await part(1, 2)];

    const expected = [first.slug, second.slug, last.slug];
    expect((await getPost(second.slug, "en"))?.series?.parts.map((entry) => [entry.slug, entry.part])).toEqual(
      expected.map((entry, index) => [entry, index + 1]),
    );
    expect((await getSeries(slug, "en"))?.posts.map((post) => post.slug)).toEqual(expected);
    expect((await listSeries()).find((entry) => entry.slug === slug)?.count).toBe(3);
  });
});

test("a series without published posts has no page", async () => {
  const slug = unique("series");
  await prisma.series.create({ data: { slug, title: "Soon" } });
  expect(await getSeries(slug, "en")).toBeNull();
  expect((await listSeries()).some((entry) => entry.slug === slug)).toBe(false);
});

test("an author has a page only with an address, a name and something published", async () => {
  const slug = unique("author");
  const author = await createUser("writer", { slug, name: "Ann Author", bio: "Writes." });
  expect(await getAuthor(slug)).toBeNull();

  await createPost(author, { status: "PUBLISHED", publishedAt: daysAgo(1) });
  expect(await getAuthor(slug)).toEqual({ name: "Ann Author", slug, bio: "Writes.", avatarUrl: null, websiteUrl: null });
});

test("related posts share tags or words, and never include the post itself or drafts", async () => {
  const author = await createUser("writer");
  const tag = await createTag();
  const word = unique("orchid").replaceAll("-", "");
  const live = { status: "PUBLISHED", publishedAt: daysAgo(1) } as const;
  const post = await createPost(author, { ...live, title: `Growing ${word}`, ...tagged(tag.id) });
  const sameTag = await createPost(author, { ...live, title: "Something else", ...tagged(tag.id) });
  const sameWord = await createPost(author, { ...live, contentMdx: `More about ${word}.` });
  const draft = await createPost(author, { title: word, ...tagged(tag.id) });

  const ids = (await listRelatedPosts(post.id, 10, "en")).map(({ id }) => id);
  expect(ids).toEqual(expect.arrayContaining([sameTag.id, sameWord.id]));
  expect(ids).not.toContain(post.id);
  expect(ids).not.toContain(draft.id);
});

describe("translations", () => {
  test("readers get the approved text in their language, and the original otherwise", async () => {
    const author = await createUser("writer");
    const [tag, slug, word] = [await createTag(), unique("series"), unique("mangga").replaceAll("-", "")];
    const series = await prisma.series.create({ data: { slug, title: "Fruit" } });
    const live = { status: "PUBLISHED", publishedAt: daysAgo(1), seriesId: series.id, ...tagged(tag.id) } as const;
    const post = await createPost(author, { ...live, title: "About mangoes", contentMdx: "Sweet." });
    const other = await createPost(author, { ...live, title: "About pears", publishedAt: daysAgo(2) });
    const data = { locale: "id", contentMdx: `Manis ${"kata ".repeat(300)}`, wordCount: 301 };
    await prisma.postTranslation.create({ data: { ...data, postId: post.id, title: `Tentang ${word}`, status: "PUBLISHED" } });
    await prisma.postTranslation.create({ data: { ...data, postId: other.id, title: `Rahasia ${word}`, status: "IN_REVIEW" } });

    const titles = async (locale: "en" | "id") =>
      (await listPosts({ tag: tag.slug }, 1, locale)).posts.map((entry) => [entry.title, entry.locale, entry.minutes]);
    expect(await titles("id")).toEqual([[`Tentang ${word}`, "id", 2], ["About pears", "en", 1]]);
    expect(await titles("en")).toEqual([["About mangoes", "en", 1], ["About pears", "en", 1]]);

    const translated = await getPost(post.slug, "id");
    expect(translated).toMatchObject({ title: `Tentang ${word}`, locale: "id", locales: ["en", "id"] });
    expect(translated?.contentMdx).toContain("Manis");
    expect(translated?.series?.parts.map(({ title }) => title)).toEqual(["About pears", `Tentang ${word}`]);
    expect(await getPost(other.slug, "id")).toMatchObject({ title: "About pears", locale: "en", locales: ["en"] });

    const search = async (locale: "en" | "id") => (await searchPosts({ query: word, locale })).results.map(({ title }) => title);
    expect(await search("id")).toEqual([`Tentang ${word}`]);
    expect(await search("en")).toEqual([]);
  });

  test("a post written in Indonesian can have an English translation", async () => {
    const post = await createPost(await createUser("writer"), { status: "PUBLISHED", publishedAt: daysAgo(1), title: "Halo", locale: "id" });
    expect(await getPost(post.slug, "en")).toMatchObject({ title: "Halo", locale: "id", locales: ["id"] });
    await prisma.postTranslation.create({ data: { postId: post.id, locale: "en", title: "Hello", contentMdx: "Hi", status: "PUBLISHED" } });
    expect(await getPost(post.slug, "en")).toMatchObject({ title: "Hello", locale: "en", locales: ["id", "en"] });
    expect(await getPost(post.slug, "id")).toMatchObject({ title: "Halo", locale: "id" });
  });
});
