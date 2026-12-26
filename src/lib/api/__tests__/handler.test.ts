// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from "vitest";
import { z } from "zod";

const authMock = vi.hoisted(() => vi.fn());
const database = vi.hoisted(() => ({ enabled: true }));

vi.mock("@/lib/auth", () => ({ auth: authMock, loadActiveUser: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  get isDatabaseEnabled() {
    return database.enabled;
  },
  prisma: {},
}));

import { conflict } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { resetRateLimits } from "@/lib/ratelimit";

const url = "https://devlogia.test/api/example";
const post = (body: BodyInit | undefined, headers: Record<string, string> = {}) =>
  new Request(url, { method: "POST", body, headers });
const read = async (response: Response) => ({ status: response.status, body: await response.json() });

beforeEach(() => {
  database.enabled = true;
  resetRateLimits();
  authMock.mockReset().mockResolvedValue({ user: { id: "u1", role: "editor", isActive: true } });
});

describe("route", () => {
  test("checks access before it looks at the input", async () => {
    const handler = vi.fn(() => ({}));
    const guarded = route({ access: "user:list", body: z.object({ name: z.string() }) }, handler);

    expect(await read(await guarded(post("{}")))).toEqual({ status: 403, body: { error: "Forbidden", code: "forbidden" } });
    authMock.mockResolvedValue(null);
    expect((await guarded(post("{}"))).status).toBe(401);
    authMock.mockResolvedValue({ user: { id: "u1", role: "superadmin", isActive: false } });
    expect((await guarded(post("{}"))).status).toBe(401);
    expect(handler).not.toHaveBeenCalled();
  });

  test("does not read the session for public routes", async () => {
    await route({ access: "public" }, () => ({ ok: true }))(new Request(url));
    expect(authMock).not.toHaveBeenCalled();
  });

  test("reports every invalid field in one format", async () => {
    const guarded = route(
      { access: "public", body: z.object({ title: z.string().min(3, "Too short"), tags: z.array(z.string()) }) },
      () => ({}),
    );
    expect(await read(await guarded(post(JSON.stringify({ title: "a", tags: [1] }))))).toEqual({
      status: 400,
      body: {
        error: "title: Too short",
        code: "invalid_request",
        issues: [
          { path: "title", message: "Too short" },
          { path: "tags.0", message: expect.any(String) },
        ],
      },
    });
  });

  test("rejects malformed and oversized bodies", async () => {
    const guarded = route({ access: "public", body: z.object({}).loose(), maxBodyBytes: 20 }, () => ({}));

    expect((await read(await guarded(post("{not json")))).body.error).toBe("Request body must be valid JSON");
    expect((await guarded(post(JSON.stringify({ a: "x".repeat(30) })))).status).toBe(413);

    // No Content-Length: the limit has to hold while streaming.
    const endless = new ReadableStream({
      pull(controller) {
        controller.enqueue(new Uint8Array(16));
      },
    });
    const streamed = new Request(url, { method: "POST", body: endless, duplex: "half" } as RequestInit);
    expect((await guarded(streamed)).status).toBe(413);
  });

  test("answers expected errors as written and hides everything else", async () => {
    const expected = route({ access: "public" }, () => {
      throw conflict("Already changed", { details: { current: 2 } });
    });
    expect(await read(await expected(new Request(url)))).toEqual({
      status: 409,
      body: { current: 2, error: "Already changed", code: "conflict" },
    });

    const unexpected = route({ access: "public" }, () => {
      throw new Error("connect ECONNREFUSED mysql://root:hunter2@db");
    });
    const response = await read(await unexpected(new Request(url)));
    expect(response.status).toBe(500);
    expect(JSON.stringify(response.body)).not.toMatch(/hunter2|ECONNREFUSED/);
  });

  test.each([
    ["P2025", 404],
    ["P2002", 409],
    ["P1001", 500],
  ])("maps Prisma error %s to %i", async (code, status) => {
    const failing = route({ access: "public" }, () => {
      throw Object.assign(new Error("prisma internals"), { code });
    });
    const response = await read(await failing(new Request(url)));
    expect(response.status).toBe(status);
    expect(JSON.stringify(response.body)).not.toContain("internals");
  });

  test("answers 503 without a database unless the route opts out", async () => {
    database.enabled = false;
    expect((await route({ access: "public" }, () => ({}))(new Request(url))).status).toBe(503);
    expect((await route({ access: "public", requiresDatabase: false }, () => ({}))(new Request(url))).status).toBe(200);
  });

  test("limits per user and says when to retry", async () => {
    const limited = route(
      { access: "session", rateLimit: { name: "test", limit: 2, windowMs: 60_000, by: "user" } },
      () => ({ ok: true }),
    );
    const first = await limited(new Request(url));
    expect(first.headers.get("x-ratelimit-remaining")).toBe("1");
    await limited(new Request(url));
    const third = await limited(new Request(url));
    expect(third.status).toBe(429);
    expect(third.headers.get("retry-after")).toBeTruthy();

    authMock.mockResolvedValue({ user: { id: "u2", role: "editor", isActive: true } });
    expect((await limited(new Request(url))).status).toBe(200);
  });

  test("keeps responses private unless the handler chose otherwise", async () => {
    const plain = await route({ access: "public" }, () => ({}))(new Request(url));
    expect(plain.headers.get("cache-control")).toBe("private, no-store");
    const cached = await route({ access: "public" }, () => new Response("x", { headers: { "Cache-Control": "public, max-age=5" } }))(
      new Request(url),
    );
    expect(cached.headers.get("cache-control")).toBe("public, max-age=5");
  });

  test("passes repeated query parameters as an array", async () => {
    const guarded = route(
      { access: "public", query: z.object({ tag: z.array(z.string()), q: z.string() }) },
      ({ query }) => query,
    );
    expect(await (await guarded(new Request(`${url}?tag=a&tag=b&q=x`))).json()).toEqual({ tag: ["a", "b"], q: "x" });
  });
});
