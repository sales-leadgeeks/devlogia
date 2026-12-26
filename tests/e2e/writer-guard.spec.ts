import { expect, test } from "@playwright/test";

import { loginAsWriter } from "./auth-helper";
import { expectSaved } from "./helpers";

test("writer can save and submit drafts but not publish them", async ({ page }) => {
  await loginAsWriter(page);

  await page.goto("/admin/posts/new");
  await expect(page.getByRole("heading", { name: /create a new post/i })).toBeVisible();

  await expect(page.getByRole("button", { name: /save draft/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /publish/i })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /schedule/i })).toHaveCount(0);

  const title = `Writer Draft ${Date.now()}`;
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("Content", { exact: true }).fill("Writer guard test content.");

  await page.getByRole("button", { name: /save draft/i }).click();
  await expectSaved(page);
  await expect(page.getByTestId("post-status")).toHaveText("Draft");

  await page.getByRole("button", { name: "Submit for review" }).click();
  await expect(page.getByTestId("post-status")).toHaveText("In review");
  await expect(page.getByRole("button", { name: /approve|publish/i })).toHaveCount(0);
});
