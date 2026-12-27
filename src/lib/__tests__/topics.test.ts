import { describe, expect, it, vi } from "vitest";

import { commonWords, groupByMeaning } from "@/lib/topics";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

const item = (id: string, ...vector: number[]) => ({ id, vector });
const ids = (groups: ReturnType<typeof groupByMeaning>) => groups.map(({ members }) => members.map(({ id }) => id));

describe("groupByMeaning", () => {
  const items = [item("db1", 1, 0.1, 0), item("css1", 0, 1, 0.1), item("db2", 0.9, 0.2, 0), item("css2", 0.1, 0.9, 0), item("ai1", 0, 0.1, 1)];

  it("puts articles with a similar meaning together, always the same way", () => {
    expect(ids(groupByMeaning(items, 3)).map((group) => group.sort()).sort()).toEqual([["ai1"], ["css1", "css2"], ["db1", "db2"]]);
    expect(ids(groupByMeaning(items, 3))).toEqual(ids(groupByMeaning(items, 3)));
  });

  it("works with less than it is asked for", () => {
    expect(groupByMeaning([], 3)).toEqual([]);
    expect(ids(groupByMeaning([items[0]], 3))).toEqual([["db1"]]);
    // Identical articles are one topic.
    expect(ids(groupByMeaning([item("a", 1, 0), item("b", 1, 0)], 2))).toEqual([["a", "b"]]);
  });
});

it("names a topic after its tags, and after words its articles share", () => {
  const tags = (...names: string[]) => names.map((name) => ({ tag: { name } }));
  const words = commonWords([
    { title: "Prisma migrations with care", summary: "Migrations without downtime", tags: tags("Prisma") },
    { title: "Faster migrations", summary: null, tags: tags("Prisma", "MySQL") },
  ]);
  expect(words.slice(0, 2)).toEqual(["prisma", "migrations"]);
  expect(words).not.toContain("with");
});
