import { beforeEach, describe, expect, test, vi } from "vitest";

const authMock = vi.fn(async () => ({ user: { id: "u1", role: "viewer" } }));
const findManyBookmarksMock = vi.fn<() => Promise<Record<string, unknown>[]>>(async () => []);
const deleteManyBookmarksMock = vi.fn(async () => ({ count: 0 }));
const createBookmarkMock = vi.fn(async () => ({ id: "b1" }));

const dbState = { enabled: true };

vi.mock("@/lib/auth", () => ({
  auth: () => authMock(),
}));

vi.mock("@/lib/prisma", () => ({
  get isDatabaseEnabled() {
    return dbState.enabled;
  },
  prisma: {
    bookmark: {
      findMany: findManyBookmarksMock,
      create: createBookmarkMock,
      deleteMany: deleteManyBookmarksMock,
    },
    post: { findFirst: vi.fn(async () => ({ id: "p1" })) },
  },
}));

describe("/api/bookmarks", () => {
  beforeEach(() => {
    dbState.enabled = true;
    authMock.mockResolvedValue({ user: { id: "u1", role: "viewer" } });
    findManyBookmarksMock.mockReset();
    createBookmarkMock.mockReset();
    deleteManyBookmarksMock.mockReset();
    findManyBookmarksMock.mockResolvedValue([]);
    deleteManyBookmarksMock.mockResolvedValue({ count: 0 });
  });

  test("GET returns saved bookmarks for user", async () => {
    findManyBookmarksMock.mockResolvedValueOnce([
      { id: "b1", postId: "p1", createdAt: new Date(), post: { title: "Post 1", slug: "post-1" } },
    ]);

    const { GET } = await import("./route");
    const res = await GET(new Request("http://localhost:3001/api/bookmarks"));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.bookmarks).toHaveLength(1);
  });

  test("POST creates a bookmark if not existing", async () => {
    const { POST } = await import("./route");
    const req = new Request("http://localhost:3001/api/bookmarks", {
      method: "POST",
      body: JSON.stringify({ postId: "p1" }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.bookmarked).toBe(true);
    expect(createBookmarkMock).toHaveBeenCalledOnce();
  });
});
