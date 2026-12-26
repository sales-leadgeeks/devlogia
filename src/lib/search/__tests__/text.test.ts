import { describe, expect, test } from "vitest";

import {
  booleanQuery,
  buildVocabulary,
  correctTerms,
  editDistance,
  highlight,
  isIndexed,
  plainText,
  queryTerms,
  snippet,
  textSimilarity,
} from "@/lib/search/text";

const text = (parts: ReadonlyArray<{ text: string }>) => parts.map((part) => part.text).join("");
const matched = (parts: ReadonlyArray<{ text: string; isMatch: boolean }>) => parts.filter((part) => part.isMatch).map((part) => part.text);

test("a query becomes words without operators, stopwords and repetitions", () => {
  expect(queryTerms('How to use "Next.js" with the +CACHE cache')).toEqual(["use", "next", "js", "cache"]);
  expect(queryTerms("to be")).toEqual(["to", "be"]);
  expect(queryTerms("-+*()~")).toEqual([]);
  expect(queryTerms("a1 b2 c3 d4 e5 f6 g7 h8 i9 j10")).toHaveLength(8);
});

test("short words, stopwords and unspaced scripts do not go to the index", () => {
  expect(["go", "the", "検索"].map(isIndexed)).toEqual([false, false, false]);
  expect(["cache", "größe"].map(isIndexed)).toEqual([true, true]);
  expect(booleanQuery(["next", "cache"], "all")).toBe("+next* +cache*");
  expect(booleanQuery(["next", "cache"], "any")).toBe("next* cache*");
});

test("Markdown becomes the text a reader sees", () => {
  expect(plainText("## Title\n\n- **bold** and [a link](https://x.test/a_b)\n\n```js\nsecret()\n```\n<Callout>note</Callout>")).toBe(
    "Title bold and a link note",
  );
});

describe("highlighting", () => {
  test("marks words that start with a term, in any case, and loses no text", () => {
    const parts = highlight("Caching: the cache of Recache", ["cach"]);
    expect(matched(parts)).toEqual(["Caching", "cache"]);
    expect(text(parts)).toBe("Caching: the cache of Recache");
  });

  test("has no matches without terms", () => {
    expect(highlight("text", [])).toEqual([{ text: "text", isMatch: false }]);
    expect(highlight("", ["a"])).toEqual([]);
  });

  test("a snippet surrounds the first match and cuts between words", () => {
    const parts = snippet(`${"before ".repeat(60)}needle ${"after ".repeat(60)}`, ["needle"]);
    expect(matched(parts)).toEqual(["needle"]);
    expect(text(parts)).toMatch(/^… before .* after …$/);
    expect(text(parts).length).toBeLessThan(200);
  });

  test("a snippet without a match is the beginning", () => {
    expect(text(snippet("short text", ["none"]))).toBe("short text");
  });
});

describe("corrections", () => {
  const vocabulary = buildVocabulary(["Prisma migrations", "Prisma caching", "Typescript patterns", "Prism"]);

  test.each([
    ["prsima", "prisma"],
    ["migratoins", "migrations"],
    ["typescrpit", "typescript"],
  ])("%s becomes %s", (typo, word) => {
    expect(correctTerms([typo], vocabulary)).toEqual([word]);
  });

  test("known, short and unrelated words stay as they are", () => {
    expect(correctTerms(["prisma"], vocabulary)).toBeNull();
    expect(correctTerms(["pri"], vocabulary)).toBeNull();
    expect(correctTerms(["zebra"], vocabulary)).toBeNull();
    expect(correctTerms(["zebra", "cachnig"], vocabulary)).toEqual(["zebra", "caching"]);
  });

  test("distances stop above the limit", () => {
    expect(editDistance("abcd", "abdc", 2)).toBe(1);
    expect(editDistance("kitten", "sitting", 3)).toBe(3);
    expect(editDistance("kitten", "sitting", 1)).toBe(2);
    expect(editDistance("a", "abcdef", 2)).toBe(3);
  });
});

test("titles are similar by their letters", () => {
  expect(textSimilarity("Prisma in production", "Prisma in Production!")).toBe(1);
  expect(textSimilarity("Running Prisma in production", "Prisma in production")).toBeGreaterThan(0.6);
  expect(textSimilarity("Prisma in production", "A walk by the sea")).toBeLessThan(0.2);
  expect(textSimilarity("", "")).toBe(0);
});
