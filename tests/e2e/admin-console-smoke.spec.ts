import { expect, test } from "@playwright/test";

import { createPostViaApi, loginAsSuperadmin, uniquePostName } from "./helpers";

// Complements visual-smoke.spec.ts (dashboard, posts, pages, users, media,
// analytics) with the admin surfaces it does not cover.
test.describe("admin console smoke", () => {
  test("posts bulk bar, SEO overrides, comments, audit and settings render", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await loginAsSuperadmin(page);

    const title = uniquePostName("Console Smoke Post");
    await createPostViaApi(page, {
      title,
      slug: `console-smoke-post-${Date.now()}`,
      summary: "Fixture for admin console smoke coverage.",
      contentMdx: `# ${title}\n\nBody.`,
    });

    await page.goto("/admin/posts");
    await expect(page.getByRole("heading", { name: "Posts" })).toBeVisible();
    await expect(page.getByText(title)).toBeVisible();
    const checkboxes = page.locator('input[type="checkbox"]');
    await expect(checkboxes.nth(1)).toBeVisible();
    await checkboxes.nth(1).check();
    await expect(page.getByText(/^\d+ posts? selected$/)).toBeVisible();

    await page.goto("/admin/posts/new");
    await expect(page.getByRole("heading", { name: /create a new post/i })).toBeVisible();
    await page.getByText("Search and sharing").click();
    await expect(page.getByLabel("SEO title")).toBeVisible();

    await page.goto("/admin/comments");
    await expect(page.getByRole("heading", { name: /comments moderation/i })).toBeVisible();
    for (const status of ["all", "pending", "approved", "spam"]) {
      await expect(page.getByRole("link", { name: new RegExp(`^${status} \\(\\d+\\)$`, "i") })).toBeVisible();
    }

    await page.goto("/admin/audit");
    await expect(page.getByRole("heading", { name: /audit trail/i })).toBeVisible();

    // Keys from the environment are listed, but their plaintext must not reach the browser.
    const keysPage = await page.goto("/admin/api-keys");
    await expect(page.getByRole("heading", { name: "Keys from the environment" })).toBeVisible();
    const environmentKey = process.env.DEVLOGIA_SDK_TOKEN!;
    expect(environmentKey).toBeTruthy();
    expect(await keysPage!.text()).not.toContain(environmentKey);
    expect(await page.content()).not.toContain(environmentKey);

    await page.goto("/admin/settings");
    await expect(page.getByRole("heading", { name: "Contact form", exact: true })).toBeVisible();
  });
});
