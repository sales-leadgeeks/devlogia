import { randomInt } from "node:crypto";
import { beforeAll, describe, expect, test } from "vitest";

import { GET as search } from "@/app/api/posts/search/route";
import { searchPosts } from "@/lib/search/posts";

import { createPost, createUser, prisma, unique } from "./helpers/fixtures";
import { call } from "./helpers/request";

/** A made-up word, so that posts of other test files never match. */
const madeUpWord = () => Array.from({ length: 12 }, () => "bcdfghjklmnpqrstvwxz"[randomInt(20)]).join("");
const word = madeUpWord();
const tag = { name: `Topic ${madeUpWord()}`, slug: unique("search") };
const live = (day: string) => ({ status: "PUBLISHED" as const, publishedAt: new Date(day) });
const ids: Record<"title" | "body" | "tagged" | "draft" | "future", string> = {} as never;

const find = async (options: Omit<Parameters<typeof searchPosts>[0], "query"> & { query?: string }) =>
  searchPosts({ query: word, ...options });
const found = (result: Awaited<ReturnType<typeof searchPosts>>) => result.results.map(({ id }) => id);

beforeAll(async () => {
  const author = await createUser("writer");
  const filler = "Unrelated words about the weather and the sea. ".repeat(20);
  const { id: tagId } = await prisma.tag.create({ data: tag });
  ids.title = (await createPost(author, { ...live("2001-05-01"), title: `Guide to ${word}`, contentMdx: filler })).id;
  ids.body = (
    await createPost(author, { ...live("2003-05-01"), contentMdx: `${filler}\n\n## Notes\n\nHere **${word}** appears once. ${filler}` })
  ).id;
  ids.tagged = (
    await createPost(author, { ...live("2002-05-01"), contentMdx: `${filler} ${word}`, tags: { create: { tagId } } } as object)
  ).id;
  ids.draft = (await createPost(author, { title: word })).id;
  ids.future = (await createPost(author, { status: "PUBLISHED", publishedAt: new Date(Date.now() + 86_400_000), title: word })).id;
});

describe("search", () => {
  test("ranks a match in the title above one in the text, and hides what is not public", async () => {
    const result = await find({});
    expect(found(result)[0]).toBe(ids.title);
    expect([...found(result)].sort()).toEqual([ids.title, ids.body, ids.tagged].sort());
    expect(result.correctedQuery).toBeNull();
  });

  test("shows the passage with the match, without Markdown", async () => {
    const hit = (await find({})).results.find(({ id }) => id === ids.body)!;
    expect(hit.snippet.filter((part) => part.isMatch).map((part) => part.text)).toEqual([word]);
    expect(hit.snippet.map((part) => part.text).join("")).not.toMatch(/\*\*|##/);
  });

  test("filters by tag and year and sorts by date", async () => {
    expect(found(await find({ tag: tag.slug }))).toEqual([ids.tagged]);
    expect(found(await find({ year: 2003 }))).toEqual([ids.body]);
    expect(found(await find({ year: 2010 }))).toEqual([]);
    expect(found(await find({ sort: "newest" }))).toEqual([ids.body, ids.tagged, ids.title]);
  });

  test("a tag with the name of the query finds its posts", async () => {
    expect(found(await find({ query: tag.slug }))).toContain(ids.tagged);
  });

  test.each(["relevance", "newest"] as const)("pages through all results sorted by %s without repeating any", async (sort) => {
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page: Awaited<ReturnType<typeof searchPosts>> = await find({ sort, limit: 1, cursor });
      seen.push(...found(page));
      cursor = page.nextCursor;
    } while (cursor && seen.length < 10);
    expect(seen).toHaveLength(3);
    expect(new Set(seen).size).toBe(3);
  });

  test("corrects a typing error and says so", async () => {
    const typo = word.slice(0, 5) + word.slice(6);
    const result = await find({ query: typo });
    expect(result.correctedQuery).toBe(word);
    expect(found(result)).toContain(ids.title);
  });

  test("falls back to some of the words when no post has all of them", async () => {
    expect(found(await find({ query: `${word} ${madeUpWord()}` }))).toContain(ids.title);
  });

  test("treats search operators and wildcards as text", async () => {
    for (const query of [`+${word} -guide`, `"${word}" @5 ~()<>*`, "%", "_", "+", "*", "'; DROP TABLE Post; --"]) {
      await expect(find({ query })).resolves.toHaveProperty("results");
    }
    expect(found(await find({ query: "%" }))).toEqual([]);
  });

  test("finds short words and scripts without spaces", async () => {
    const author = await createUser("writer");
    const post = await createPost(author, { ...live("2004-01-01"), title: `Qz ${word.slice(0, 6)}x 全文検索の話` });
    expect(found(await find({ query: `qz ${word.slice(0, 6)}x` }))).toEqual([post.id]);
    expect(found(await find({ query: "全文検索" }))).toContain(post.id);
  });
});

describe("GET /api/posts/search", () => {
  test("answers with results and a cursor, and refuses invalid filters", async () => {
    const first = await call(search, { path: `/api/posts/search?q=${word}&limit=2` });
    expect(first.status).toBe(200);
    expect(first.body.results).toHaveLength(2);
    const next = await call(search, { path: `/api/posts/search?q=${word}&limit=2&cursor=${first.body.nextCursor}` });
    expect(next.body).toMatchObject({ nextCursor: null, results: [expect.anything()] });

    for (const query of ["year=abc", "limit=0", "limit=51", "sort=random"]) {
      expect((await call(search, { path: `/api/posts/search?q=${word}&${query}` })).status).toBe(400);
    }
  });

  test("an unreadable cursor starts from the beginning", async () => {
    expect((await call(search, { path: `/api/posts/search?q=${word}&cursor=nonsense` })).body.results).toHaveLength(3);
  });
});
