import { expect, test } from "@playwright/test";

import { loginAsSuperadmin } from "./auth-helper";

// The server decides the final header (config, proxy and handler all touch it), so check it there.
const PRIVATE = [
  "/api/admin/api-keys",
  "/api/admin/comments",
  "/api/admin/media",
  "/api/admin/pages",
  "/api/admin/posts",
  "/api/admin/reviews",
  "/api/admin/users",
  "/api/analytics",
  "/api/auth/session",
  "/api/bookmarks",
  "/api/feed/personal",
  "/api/health",
  "/api/posts/search?q=ai",
];
const PUBLIC = ["/api/posts", "/api/pages", "/api/rss", "/api/sitemap", "/api/openapi.json"];

test("shared caches may store public API responses only", async ({ page }) => {
  await loginAsSuperadmin(page);

  for (const path of PRIVATE) {
    const response = await page.request.get(path);
    expect(response.status(), path).toBe(200);
    expect(response.headers()["cache-control"], path).toBe("private, no-store");
  }

  for (const path of PUBLIC) {
    const response = await page.request.get(path);
    expect(response.status(), path).toBe(200);
    expect(response.headers()["cache-control"], path).toMatch(/s-maxage=|max-age=/);
    expect(response.headers()["cache-control"], path).not.toContain("private");
  }

  await page.context().clearCookies();
  const denied = await page.request.get("/api/admin/users");
  expect(denied.status()).toBe(401);
  expect(denied.headers()["cache-control"]).toBe("private, no-store");
});
