import { expect, test } from "@playwright/test";

import { loginAsSuperadmin } from "./helpers";

test("unknown public addresses answer 404 with a way on", async ({ page }) => {
  for (const path of ["/no-such-page", "/blog/no-such-article", "/blog/tags/no-such-tag", "/blog/page/9999", "/blog/archive/1999/13", "/a/b/c"]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("There is nothing at this address");
    await expect(page).toHaveTitle(/^.+ · Devlogia$/);
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  }
  await page.getByRole("searchbox", { name: "Search articles" }).fill("prisma");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page).toHaveURL(/\/search\?q=prisma$/);
});

test("unknown addresses in the console and the developer portal keep their navigation", async ({ page }) => {
  await page.goto("/developers/docs/no-such-guide");
  await expect(page.getByRole("heading", { name: "This guide does not exist" })).toBeVisible();
  await expect(page).toHaveTitle(/^Guide not found/);
  await expect(page.getByRole("navigation", { name: "Developer portal navigation" })).toBeVisible();

  await loginAsSuperadmin(page);
  for (const path of ["/admin/no-such-page", "/admin/posts/no-such-post"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "This does not exist" })).toBeVisible();
    await expect(page).toHaveTitle(/^(This does not exist|Post not found)/);
    await expect(page.getByRole("link", { name: "Dashboard" }).first()).toBeVisible();
  }
});

test("old preview links and the maintenance page say what they are", async ({ page }) => {
  await page.goto("/preview/posts/no-such-post?token=x");
  await expect(page).toHaveTitle(/^There is nothing at this address/);
  await page.goto("/maintenance");
  await expect(page).toHaveTitle(/^We will be right back/);
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
});
