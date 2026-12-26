// @vitest-environment node
import { globSync } from "node:fs";
import path from "node:path";

import { unstable_getResponseFromNextConfig } from "next/experimental/testing/server";
import { describe, expect, test } from "vitest";

import nextConfig from "../../../../next.config";
import { PRIVATE_CACHE_CONTROL, PUBLIC_CACHEABLE_API_PATHS } from "@/lib/api/cache-policy";

const appDir = path.resolve(__dirname, "../../../app");
const apiPaths = globSync("api/**/route.{ts,tsx}", { cwd: appDir }).map(
  (file) => `/${path.posix.dirname(file.replaceAll("\\", "/")).replace(/\[\.{3}[^\]]+\]|\[[^\]]+\]/g, "abc123")}`,
);

async function configuredCacheControl(pathname: string) {
  const response = await unstable_getResponseFromNextConfig({
    url: `https://devlogia.test${pathname}`,
    nextConfig,
  });
  return response.headers.get("cache-control");
}

describe("API cache policy", () => {
  test("finds the route files it is meant to check", () => {
    expect(apiPaths.length).toBeGreaterThan(80);
    expect(apiPaths).toContain("/api/admin/users/abc123");
  });

  test.each(apiPaths)("%s is private unless it is listed as cacheable", async (pathname) => {
    const isCacheable = (PUBLIC_CACHEABLE_API_PATHS as readonly string[]).includes(pathname);
    expect(await configuredCacheControl(pathname)).toBe(isCacheable ? null : PRIVATE_CACHE_CONTROL);
  });

  test.each(["/api/posts/abc/comments", "/api/posts/search", "/api/pagesx", "/api/admin/media/cover.png"])(
    "%s does not inherit the policy of a similar path",
    async (pathname) => {
      expect(await configuredCacheControl(pathname)).toBe(PRIVATE_CACHE_CONTROL);
    },
  );
});
