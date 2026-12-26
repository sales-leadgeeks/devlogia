import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const live = (slug: string) => ({ paths: [`/blog/${slug}`], hasEvents: true });
const publishDueContentMock = vi.fn(async () => ({
  published: 3,
  failed: 0,
  effects: [live("one"), live("two"), live("three")],
}));
const revalidatePathMock = vi.fn();
const revalidateTagMock = vi.fn();
const processOutboxMock = vi.fn(async () => ({ events: 0, delivered: 0, retrying: 0, dead: 0 }));

vi.mock("@/lib/prisma", () => ({ isDatabaseEnabled: true, prisma: {} }));
vi.mock("next/cache", () => ({ revalidatePath: revalidatePathMock, revalidateTag: revalidateTagMock }));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (task: () => Promise<void>) => void task(),
}));
vi.mock("@/lib/outbox", () => ({ processOutbox: processOutboxMock }));

vi.mock("@/lib/cms/scheduled-publishing", () => ({
  publishDueContent: publishDueContentMock,
}));

describe("/api/cron/publish-scheduled", () => {
  beforeEach(async () => {
    // Importing the generated Prisma client reads .env, so that has to happen before the reset.
    await import("./route");
    delete process.env.CRON_SECRET;
    publishDueContentMock.mockClear();
    revalidatePathMock.mockClear();
    revalidateTagMock.mockClear();
    processOutboxMock.mockClear();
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
    expect(publishDueContentMock).toHaveBeenCalledOnce();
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

    const cleared = revalidatePathMock.mock.calls.map(([path]) => path);
    expect(cleared).toEqual(expect.arrayContaining(["/blog/one", "/blog/two", "/blog/three", "/rss.xml"]));
    // Every page that lists posts carries this tag.
    expect(revalidateTagMock).toHaveBeenCalledExactlyOnceWith("content", { expire: 0 });
    expect(new Set(cleared).size).toBe(cleared.length);
    expect(processOutboxMock).toHaveBeenCalledOnce();
  });

  test("leaves the cache alone when nothing was due", async () => {
    publishDueContentMock.mockResolvedValueOnce({ published: 0, failed: 0, effects: [] });
    const { GET } = await import("./route");
    await GET(new Request("http://localhost:3001/api/cron/publish-scheduled"));

    expect(revalidatePathMock).not.toHaveBeenCalled();
    expect(revalidateTagMock).not.toHaveBeenCalled();
    expect(processOutboxMock).not.toHaveBeenCalled();
  });
});
