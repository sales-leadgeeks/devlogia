import { expect, test } from "@playwright/test";

import { expectSaved, loginAsSuperadmin, loginAsWriter } from "./helpers";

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

test("a writer does not see the drafts of others on the dashboard", async ({ page }) => {
  await loginAsSuperadmin(page);
  const title = `Private Draft ${Date.now()}`;
  const response = await page.request.post("/api/admin/posts", {
    data: { title, slug: `private-draft-${Date.now()}`, contentMdx: "Not for everybody." },
  });
  expect(response.status()).toBe(201);
  await page.goto("/admin/dashboard");
  await expect(page.getByRole("link", { name: new RegExp(title) })).toBeVisible();

  await page.context().clearCookies();
  await loginAsWriter(page);
  await page.goto("/admin/dashboard");
  await expect(page.getByRole("heading", { name: "Recent updates" })).toBeVisible();
  await expect(page.getByText(title)).toHaveCount(0);
});
