import { describe, expect, it } from "vitest";

import { readListParams } from "@/lib/admin/list-params";
import { decodeCursor, encodeCursor, findPage } from "@/lib/pagination";

describe("cursors", () => {
  it("encodes and decodes cursors", () => {
    const payload = { id: "abc", sortKey: new Date("2024-01-01T00:00:00Z").toISOString() };
    const cursor = encodeCursor(payload);
    expect(cursor).toMatch(/^[\w-]+$/);
    expect(decodeCursor(cursor)).toEqual(payload);
  });

  it("treats everything else as no cursor", () => {
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
    for (const value of [undefined, null, "", "_", "sample", encode(null), encode({ id: 1, sortKey: "a" }), encode([])]) {
      expect(decodeCursor(value)).toBeNull();
    }
  });
});

describe("findPage", () => {
  type Row = { readonly id: string; readonly at: Date };
  type Where = { AND?: [{ at: { lte: Date } }, { OR: [{ at: { lt: Date } }, { id: { lt: string } }] }] };

  /** Does what the database does with the arguments. */
  const source = (rows: readonly Row[]) => async (page: { where: object; take: number }) => {
    const { AND } = page.where as Where;
    return rows
      .filter(
        (row) => !AND || (row.at <= AND[0].at.lte && (row.at < AND[1].OR[0].at.lt || row.id < AND[1].OR[1].id.lt)),
      )
      .toSorted((a, b) => b.at.getTime() - a.at.getTime() || (a.id < b.id ? 1 : -1))
      .slice(0, page.take);
  };

  it("walks through rows with the same time without skipping or repeating any", async () => {
    const same = new Date("2024-01-01T00:00:00Z");
    const rows = [..."abcdefg"].map((id) => ({ id, at: id === "a" ? new Date("2025-01-01T00:00:00Z") : same }));
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page: { items: Row[]; nextCursor: string | null } = await findPage({ cursor, limit: 2, sortBy: "at", find: source(rows) });
      seen.push(...page.items.map(({ id }) => id));
      cursor = page.nextCursor;
    } while (cursor);
    expect(seen.join("")).toBe("agfedcb");
  });

  it("starts at the beginning when the cursor holds no date", async () => {
    const rows = [{ id: "a", at: new Date() }];
    const page = await findPage({ cursor: encodeCursor({ id: "x", sortKey: "tomorrow" }), limit: 5, sortBy: "at", find: source(rows) });
    expect(page).toEqual({ items: rows, nextCursor: null });
  });
});

describe("the query string of an admin list", () => {
  const read = (params: Record<string, string | string[] | undefined>) => readListParams(Promise.resolve(params), "/admin/posts");

  it("takes only known choices and single values", async () => {
    const params = await read({ status: "DRAFT", q: " next ", cursor: ["a", "b"] });
    expect(params).toMatchObject({ search: "next", cursor: null });
    expect(params.readChoice("status", ["DRAFT", "PUBLISHED"])).toBe("DRAFT");
    expect(params.readChoice("status", ["PUBLISHED"])).toBeNull();
    expect(params.read("q").length).toBe(4);
    expect((await read({ q: "x".repeat(500) })).search).toHaveLength(200);
  });

  it("links keep the search and leave out empty filters", async () => {
    const { href } = await read({ q: "a&b" });
    expect(href({ status: "DRAFT", cursor: null })).toBe("/admin/posts?q=a%26b&status=DRAFT");
    expect((await read({})).href({})).toBe("/admin/posts");
  });
});
