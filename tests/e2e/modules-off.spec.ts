import { expect, test } from "@playwright/test";

import { loginAsSuperadmin } from "./helpers";

// These run against a second instance of the site with BETA_MODULES="none", see playwright.config.ts.
const PAGES = ["/developers", "/developers/docs/webhooks", "/admin/workspaces", "/admin/federation", "/admin/plugins", "/admin/marketplace/revenue", "/admin/submissions"];
const ROUTES = [
  ["GET", "/api/workspaces"],
  ["POST", "/api/billing/checkout"],
  ["GET", "/api/billing/revenue"],
  ["POST", "/api/webhooks/stripe"],
  ["GET", "/api/federation/query"],
  ["GET", "/api/plugins"],
  ["GET", "/api/devportal/submissions"],
] as const;

test("modules that are off do not exist, also for the owner of the site", async ({ page }) => {
  await loginAsSuperadmin(page);
  const navigation = page.getByRole("navigation", { name: "Admin sections" });
  await expect(navigation.getByRole("link", { name: "Users" })).toBeVisible();
  for (const name of ["Workspaces", "Federation", "Plugins", "Sales", "Plugin reviews"]) {
    await expect(navigation.getByRole("link", { name, exact: true })).toHaveCount(0);
  }
  for (const path of PAGES) {
    expect((await page.request.get(path)).status(), path).toBe(404);
  }
  for (const [method, path] of ROUTES) {
    expect((await page.request.fetch(path, { method })).status(), path).toBe(404);
  }
});

test("the site itself works without them, and does not mention them", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator('a[href^="/developers"]')).toHaveCount(0);
  expect((await page.request.get("/blog")).status()).toBe(200);
  expect((await page.request.get("/developers/docs/webhooks")).status()).toBe(404);
});
