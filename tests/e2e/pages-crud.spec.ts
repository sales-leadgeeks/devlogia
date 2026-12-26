import { expect, test } from "@playwright/test";

import { loginAsSuperadmin } from "./auth-helper";
import { expectSaved } from "./helpers";

test("static page lifecycle", async ({ page }) => {
  await loginAsSuperadmin(page);

  // Create
  await page.goto("/admin/pages");
  await page.getByRole("link", { name: "New page" }).click();
  await expect(page.getByRole("heading", { name: "Create a new page" })).toBeVisible();

  const title = `About Us ${Date.now()}`;
  const slug = `about-${Date.now()}`;
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("Slug").fill(slug);
  await page.getByLabel("Content", { exact: true }).fill("# About Us\n\nThis is a static page.");
  await expectSaved(page);
  await expect(page).toHaveURL(/\/admin\/pages\/(?!new)/);

  // Publish
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Publish this page" });
  await dialog.getByRole("checkbox", { name: /without a review/i }).check();
  await dialog.getByRole("button", { name: "Publish now" }).click();
  await expect(page.getByTestId("post-status")).toHaveText("Published");

  // Reload to verify persistence
  await page.reload();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue(title);
  await expect(page.getByLabel("Slug")).toHaveValue(slug);
  await expect(page.getByTestId("post-status")).toHaveText("Published");
  await page.goto(`/${slug}`);
  await expect(page.getByText("This is a static page.")).toBeVisible();

  // Delete
  await page.goto("/admin/pages");
  await page.getByRole("link", { name: title }).click();
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete page" }).click();
  await expect(page).toHaveURL(/\/admin\/pages$/);
  await expect(page.getByRole("link", { name: title })).toHaveCount(0);
  expect((await page.goto(`/${slug}`))?.status()).toBe(404);
});
