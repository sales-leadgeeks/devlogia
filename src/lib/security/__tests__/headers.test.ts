import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

import { contentSecurityPolicy, THEME_SCRIPT, THEME_SCRIPT_HASH, usesNonce } from "@/lib/security/headers";
import { isCrossSiteWrite } from "@/lib/security/origin";

const directive = (policy: string, name: string) =>
  policy.split("; ").find((entry) => entry.startsWith(`${name} `))?.slice(name.length + 1);

afterEach(() => vi.unstubAllEnvs());

describe("content security policy", () => {
  it("knows the hash of the theme script", () => {
    expect(THEME_SCRIPT_HASH).toBe(createHash("sha256").update(THEME_SCRIPT).digest("base64"));
  });

  it("allows only scripts with the nonce where people are signed in", () => {
    for (const path of ["/admin", "/admin/posts/1", "/preview/posts/1", "/internal/reviews"]) {
      expect(usesNonce(path)).toBe(true);
    }
    vi.stubEnv("NODE_ENV", "production");
    const scripts = directive(contentSecurityPolicy("/admin", "abc"), "script-src");
    expect(scripts).toBe(`'self' 'nonce-abc' 'sha256-${THEME_SCRIPT_HASH}'`);
  });

  it("never allows eval or event handlers in production, also when CI is set", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("CI", "true");
    for (const path of ["/", "/blog/post", "/administration"]) {
      expect(usesNonce(path)).toBe(false);
      const policy = contentSecurityPolicy(path);
      expect(policy).not.toContain("unsafe-eval");
      expect(directive(policy, "script-src-attr")).toBe("'none'");
      expect(directive(policy, "object-src")).toBe("'none'");
    }
    vi.stubEnv("NODE_ENV", "development");
    expect(contentSecurityPolicy("/")).toContain("'unsafe-eval'");
  });

  it("lets API responses and files run nothing", () => {
    expect(contentSecurityPolicy("/api/posts")).toMatch(/^default-src 'none';.*sandbox$/);
    expect(contentSecurityPolicy("/uploads/a.pdf")).toMatch(/^default-src 'none'/);
    expect(contentSecurityPolicy("/api/auth/signout")).toMatch(/^default-src 'self'/);
  });

  it("opens the policy for the configured analytics only", () => {
    vi.stubEnv("ANALYTICS_PROVIDER", "umami");
    vi.stubEnv("ANALYTICS_SCRIPT_URL", "https://stats.example.com/script.js");
    const policy = contentSecurityPolicy("/");
    expect(directive(policy, "script-src")).toContain("https://stats.example.com");
    expect(directive(policy, "connect-src")).toContain("https://stats.example.com");
    expect(contentSecurityPolicy("/admin", "abc")).not.toContain("stats.example.com");
    vi.stubEnv("ANALYTICS_PROVIDER", "");
    expect(contentSecurityPolicy("/")).not.toContain("stats.example.com");
  });
});

describe("requests from other websites", () => {
  const write = (headers: Record<string, string>, method = "POST") =>
    isCrossSiteWrite(new Request("http://internal:3000/api/x", { method, headers }));

  it.each([
    [{ origin: "https://evil.example" }, true],
    [{ origin: "null" }, true],
    [{ origin: "https://blog.example.evil.example", host: "blog.example" }, true],
    [{ "sec-fetch-site": "cross-site" }, true],
    [{ origin: "https://blog.example", host: "blog.example" }, false],
    [{ origin: "https://blog.example", host: "internal:3000", "x-forwarded-host": "blog.example" }, false],
    [{}, false],
  ])("%j: %s", (headers, expected) => expect(write(headers as Record<string, string>)).toBe(expected));

  it("reading is not affected", () => {
    expect(write({ origin: "https://evil.example" }, "GET")).toBe(false);
  });
});
