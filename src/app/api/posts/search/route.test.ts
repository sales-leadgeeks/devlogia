import { beforeEach, describe, expect, test, vi } from "vitest";

const searchPostsMock = vi.hoisted(() => vi.fn());
const dbState = vi.hoisted(() => ({ enabled: true }));

vi.mock("@/lib/search/posts", () => ({ searchPosts: searchPostsMock }));
vi.mock("@/lib/prisma", () => ({
  get isDatabaseEnabled() {
    return dbState.enabled;
  },
  prisma: {},
}));

const search = async (query: string) => {
  const { GET } = await import("./route");
  const response = await GET(new Request(`http://localhost:3001/api/posts/search?${query}`));
  return { status: response.status, body: await response.json() };
};

// Ranking and paging are tested on MySQL in tests/integration/search.test.ts.
describe("/api/posts/search", () => {
  beforeEach(() => {
    dbState.enabled = true;
    searchPostsMock.mockReset();
  });

  test.each(["q=", "q=%20", ""])("returns no results without a query (%j)", async (query) => {
    expect(await search(query)).toEqual({
      status: 200,
      body: { query: "", correctedQuery: null, results: [], nextCursor: null },
    });
    expect(searchPostsMock).not.toHaveBeenCalled();
  });

  test("returns no results without a database", async () => {
    dbState.enabled = false;
    expect((await search("q=next")).body.results).toEqual([]);
  });

  test("passes the query and its filters on and returns scored results", async () => {
    const result = { query: "Next.js", correctedQuery: null, results: [{ id: "p1", title: "Next.js Guide", score: 4.2 }], nextCursor: null };
    searchPostsMock.mockResolvedValueOnce(result);

    const { status, body } = await search("q=Next.js&tag=nextjs&year=2024&sort=newest&limit=5&locale=id");
    expect(status).toBe(200);
    expect(body).toEqual(result);
    expect(searchPostsMock).toHaveBeenCalledWith({ query: "Next.js", tag: "nextjs", year: 2024, sort: "newest", limit: 5, locale: "id" });
  });
});
