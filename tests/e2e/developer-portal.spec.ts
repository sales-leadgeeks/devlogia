import { expect, test } from "@playwright/test";

import { loginAsSuperadmin, loginAsWriter } from "./helpers";

test("every guide of the developer portal can be read", async ({ page }) => {
  await page.goto("/developers");
  const guides = await page.getByRole("main").locator('a[href^="/developers/"]').evaluateAll((links) => [...new Set(links.map((link) => link.getAttribute("href")!))]);
  expect(guides.length).toBeGreaterThan(5);
  for (const guide of guides) {
    const response = await page.goto(guide);
    expect(response!.status(), guide).toBe(200);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await expect(page.getByText("This guide does not exist")).toHaveCount(0);
  }
});

test("a plugin goes from its author through a review into the catalogue", async ({ page, browser }) => {
  const name = `Release notes ${Date.now()}`;
  await page.goto("/developers/submissions");
  await expect(page.getByRole("main").getByRole("link", { name: "Sign in" })).toBeVisible();

  await loginAsWriter(page);
  await page.goto("/developers/submissions");
  await page.getByLabel("Repository").fill("https://github.com/acme/release-notes");
  await page.getByLabel("Manifest").fill(JSON.stringify({ name }));
  await page.getByRole("button", { name: "Send for review" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
  await page.getByLabel("Manifest").fill(JSON.stringify({ name, version: "1.0.0" }));
  await page.getByRole("button", { name: "Send for review" }).click();
  const mine = page.getByRole("listitem").filter({ hasText: name });
  await expect(mine.getByText("In review")).toBeVisible();

  const reviewer = await (await browser.newContext()).newPage();
  await loginAsSuperadmin(reviewer);
  await reviewer.goto("/internal/reviews");
  await expect(reviewer).toHaveURL(/\/admin\/submissions$/);
  const submission = reviewer.getByRole("article", { name });
  await submission.getByLabel("Note for the author").fill("Please add a license.");
  await submission.getByRole("button", { name: "Ask for changes" }).click();
  await expect(submission).toHaveCount(0);

  await page.reload();
  await expect(mine.getByText("Please add a license.")).toBeVisible();
  await mine.getByRole("button", { name: "Change and send again" }).click();
  await page.getByLabel("Version", { exact: true }).fill("1.0.1");
  await page.getByRole("button", { name: "Send for review" }).click();
  await expect(mine.getByText("In review")).toBeVisible();

  await reviewer.reload();
  await submission.getByRole("button", { name: "Approve" }).click();
  await expect(submission).toHaveCount(0);
  await page.reload();
  await expect(mine.getByText("Approved")).toBeVisible();
  const { plugins } = await (await page.request.get("/api/plugins?limit=100")).json();
  expect(plugins).toContainEqual(expect.objectContaining({ name, version: "1.0.1" }));
  await reviewer.context().close();
});
