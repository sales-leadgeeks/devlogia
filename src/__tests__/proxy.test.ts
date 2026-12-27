// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-auth/jwt", () => ({
  getToken: vi.fn(async () => null),
}));

import { getToken } from "next-auth/jwt";

import proxy from "@/proxy";

function request(pathname: string) {
  return new NextRequest(new URL(pathname, "http://localhost:3001"), {
    headers: { "x-request-id": "req-test" },
  });
}

function expectSecurityHeaders(response: Response) {
  // Pages start from 'self', API responses from 'none'.
  expect(response.headers.get("content-security-policy")).toMatch(/^default-src '(self|none)';/);
  expect(response.headers.get("x-request-id")).toBe("req-test");
}

describe("proxy beta module gating", () => {
  beforeEach(() => {
    vi.stubEnv("MAINTENANCE_MODE", "false");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns a JSON 404 with security headers for a disabled API path", async () => {
    vi.stubEnv("BETA_MODULES", "federation");

    const response = await proxy(request("/api/billing/checkout"));

    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toContain("application/json");
    await expect(response.json()).resolves.toEqual({ error: "Not Found" });
    expectSecurityHeaders(response);
  });

  it("returns a plain 404 for a disabled page path", async () => {
    vi.stubEnv("BETA_MODULES", "federation");

    const response = await proxy(request("/developers"));

    expect(response.status).toBe(404);
    expectSecurityHeaders(response);
  });

  it("gates admin beta pages before auth runs", async () => {
    vi.stubEnv("BETA_MODULES", "federation");
    vi.stubEnv("AUTH_SECRET", "secret");

    const response = await proxy(request("/admin/marketplace"));

    expect(response.status).toBe(404);
  });

  it("gates /api/webhooks/stripe with the marketplace module", async () => {
    vi.stubEnv("BETA_MODULES", "federation");
    expect((await proxy(request("/api/webhooks/stripe"))).status).toBe(404);

    vi.stubEnv("BETA_MODULES", "marketplace");
    expect((await proxy(request("/api/webhooks/stripe"))).status).toBe(200);
  });

  it("passes enabled beta paths through with security headers", async () => {
    vi.stubEnv("BETA_MODULES", "federation,devportal");

    const apiResponse = await proxy(request("/api/federation"));
    expect(apiResponse.status).toBe(200);
    expectSecurityHeaders(apiResponse);

    const pageResponse = await proxy(request("/developers"));
    expect(pageResponse.status).toBe(200);
    expectSecurityHeaders(pageResponse);
  });

  it("never gates /api/ai/writer", async () => {
    vi.stubEnv("BETA_MODULES", "federation");
    vi.stubEnv("NODE_ENV", "production");

    const response = await proxy(request("/api/ai/writer"));

    expect(response.status).toBe(200);
    expectSecurityHeaders(response);
  });

  it("disables every beta module in production when BETA_MODULES is unset", async () => {
    vi.stubEnv("BETA_MODULES", "");
    vi.stubEnv("NODE_ENV", "production");

    expect((await proxy(request("/api/workspaces"))).status).toBe(404);
    expect((await proxy(request("/blog"))).status).toBe(200);
  });

  it("sends visitors without a cookie to the login page and API clients a 401", async () => {
    vi.stubEnv("AUTH_SECRET", "secret");
    const page = await proxy(request("/admin/posts?status=DRAFT"));
    expect(page.headers.get("location")).toBe("http://localhost:3001/admin/login?callbackUrl=%2Fadmin%2Fposts%3Fstatus%3DDRAFT");
    expect((await proxy(request("/api/admin/posts"))).status).toBe(401);
    expect((await proxy(request("/admin/reset-password?token=x"))).status).toBe(200);
    // A page that only starts like the console is a normal page.
    expect((await proxy(request("/administration"))).status).toBe(200);
  });

  it("replaces a request ID that could not be one", async () => {
    const bad = new NextRequest("http://localhost:3001/", { headers: { "x-request-id": "a b{}" } });
    expect((await proxy(bad)).headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("enables every beta module with BETA_MODULES=all in production", async () => {
    vi.stubEnv("BETA_MODULES", "all");
    vi.stubEnv("NODE_ENV", "production");

    expect((await proxy(request("/api/workspaces"))).status).toBe(200);
    expect((await proxy(request("/developers"))).status).toBe(200);
  });
});

describe("maintenance mode", () => {
  beforeEach(() => vi.stubEnv("MAINTENANCE_MODE", "true"));
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.mocked(getToken).mockResolvedValue(null);
  });

  it("closes the site with a 503 that nobody keeps", async () => {
    for (const path of ["/", "/id/blog/hello", "/robots.txt", "/sitemap.xml", "/feed.xml"]) {
      const response = await proxy(request(path));
      expect([path, response.status, response.headers.get("retry-after"), response.headers.get("cache-control")]).toEqual([path, 503, "600", "no-store"]);
      expect(response.headers.get("x-middleware-rewrite")).toBe(`http://localhost:3001/maintenance?from=${encodeURIComponent(path)}`);
      expectSecurityHeaders(response);
    }
  });

  it("closes the API for guests, but not for the console, sign-in and machines", async () => {
    for (const path of ["/api/posts", "/api/rss", "/api/subscribe"]) {
      const response = await proxy(request(path));
      expect([path, response.status]).toEqual([path, 503]);
      expect(await response.json()).toMatchObject({ code: "unavailable" });
    }
    for (const path of ["/api/health", "/api/ready", "/api/metrics", "/api/cron/run", "/api/auth/session", "/api/account/password/reset", "/admin/login"]) {
      expect([path, (await proxy(request(path))).status]).toEqual([path, 200]);
    }
    vi.mocked(getToken).mockResolvedValue({ sub: "u1" });
    expect((await proxy(request("/api/mdx/preview"))).status).toBe(200);
  });

  it("lets files through, which browsers keep for a while", async () => {
    for (const path of ["/icon.svg", "/og-default.png", "/icons/icon-192.png", "/sw.js", "/uploads/a.png"]) {
      const response = await proxy(request(path));
      expect([path, response.status, response.headers.get("x-middleware-rewrite")]).toEqual([path, 200, null]);
    }
  });
});
