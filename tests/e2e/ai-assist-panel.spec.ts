import { expect, test } from "@playwright/test";

import { loginAsSuperadmin } from "./auth-helper";

test("without a provider the editor says so and shows no dead AI buttons", async ({ page }) => {
  await loginAsSuperadmin(page);

  await page.goto("/admin/posts/new");
  await expect(page.getByRole("heading", { name: /create a new post/i })).toBeVisible();

  await expect(page.getByText("AI help for writing is not set up on this site.")).toBeVisible();
  for (const label of [/generate draft/i, /rewrite/i, /translate/i, /outline/i, /headline/i, /analyze/i, /seo suggestions/i]) {
    await expect(page.getByRole("button", { name: label })).toHaveCount(0);
  }
});
