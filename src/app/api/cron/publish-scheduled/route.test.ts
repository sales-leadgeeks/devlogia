import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const publishDueScheduledPostsMock = vi.fn(async () => ({ published: 3, slugs: ["one", "two", "three"] }));
const revalidatePathMock = vi.fn();

// The real client would load CRON_SECRET from a developer's .env file.
vi.mock("@/lib/prisma", () => ({ isDatabaseEnabled: true, prisma: {} }));
vi.mock("next/cache", () => ({ revalidatePath: revalidatePathMock }));

vi.mock("@/lib/cms/scheduled-publishing", () => ({
  publishDueScheduledPosts: publishDueScheduledPostsMock,
}));

describe("/api/cron/publish-scheduled", () => {
  beforeEach(() => {
    delete process.env.CRON_SECRET;
    publishDueScheduledPostsMock.mockClear();
    revalidatePathMock.mockClear();
  });

  afterEach(() => {
    delete process.env.CRON_SECRET;
  });

  test("triggers publishing in non-production when no CRON_SECRET is set", async () => {
    const { GET } = await import("./route");
    const req = new Request("http://localhost:3001/api/cron/publish-scheduled");
    const res = await GET(req);

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.publishedCount).toBe(3);
    expect(publishDueScheduledPostsMock).toHaveBeenCalledOnce();
  });

  test("enforces Authorization header when CRON_SECRET is set", async () => {
    process.env.CRON_SECRET = "super-secret-token";
    const { GET } = await import("./route");

    // Unauthorized request
    const reqUnauthorized = new Request("http://localhost:3001/api/cron/publish-scheduled");
    const resUnauthorized = await GET(reqUnauthorized);
    expect(resUnauthorized.status).toBe(401);

    // Authorized request with Bearer token
    const reqAuthorized = new Request("http://localhost:3001/api/cron/publish-scheduled", {
      headers: { authorization: "Bearer super-secret-token" },
    });
    const resAuthorized = await GET(reqAuthorized);
    expect(resAuthorized.status).toBe(200);
    const body = await resAuthorized.json();
    expect(body.publishedCount).toBe(3);
  });

  test("takes the secret from a header, never from the URL, and refuses to run open in production", async () => {
    process.env.CRON_SECRET = "super-secret-token";
    const { GET } = await import("./route");
    const url = "http://localhost:3001/api/cron/publish-scheduled";

    expect((await GET(new Request(`${url}?secret=super-secret-token`))).status).toBe(401);
    expect((await GET(new Request(url, { headers: { "x-cron-secret": "super-secret-token" } }))).status).toBe(200);
    expect((await GET(new Request(url, { headers: { "x-cron-secret": "super-secret-toke" } }))).status).toBe(401);

    delete process.env.CRON_SECRET;
    vi.stubEnv("NODE_ENV", "production");
    expect((await GET(new Request(url))).status).toBe(401);
    vi.unstubAllEnvs();
  });

  test("clears the cached pages of every post it published", async () => {
    const { POST } = await import("./route");
    await POST(new Request("http://localhost:3001/api/cron/publish-scheduled", { method: "POST" }));

    expect(revalidatePathMock.mock.calls.map(([path]) => path)).toEqual([
      "/blog/one",
      "/blog/two",
      "/blog/three",
      "/blog",
      "/",
    ]);
  });

  test("leaves the cache alone when nothing was due", async () => {
    publishDueScheduledPostsMock.mockResolvedValueOnce({ published: 0, slugs: [] });
    const { GET } = await import("./route");
    await GET(new Request("http://localhost:3001/api/cron/publish-scheduled"));

    expect(revalidatePathMock).not.toHaveBeenCalled();
  });
});
