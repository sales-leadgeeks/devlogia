import { expect, test } from "@playwright/test";

import { createPostViaApi, loginAsSuperadmin, uniquePostName } from "./helpers";

/** The browser of the tests names itself "HeadlessChrome", and such programs are not counted. */
const READER = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

test("a visit is counted, with how far somebody read, and the author gets their note", async ({ page, browser }) => {
  await loginAsSuperadmin(page);
  const title = uniquePostName("Counted Post");
  const contentMdx = Array.from({ length: 60 }, (_, index) => `Paragraph ${index} of a longer article.`).join("\n\n");
  const post = await createPostViaApi(page, { title, slug: `counted-${Date.now()}`, contentMdx, status: "PUBLISHED" });

  const context = await browser.newContext({ userAgent: READER });
  const reader = await context.newPage();
  await reader.goto(`/blog/${post.slug}`, { referer: "https://news.example.com/item?id=1" });
  await expect(reader.getByRole("heading", { level: 1, name: title })).toBeVisible();
  const note = `Please add an example. ${Date.now()}`;
  await reader.getByLabel("Your feedback").fill(note);
  await reader.getByRole("button", { name: "Send feedback" }).click();
  await expect(reader.getByText("The author gets your note.")).toBeVisible();
  await reader.goto("/blog/tags");
  await expect(reader.getByRole("heading", { level: 1 })).toBeVisible();
  await context.close();

  // The numbers are at most a minute old, and the job brings them up to date now.
  await page.goto("/admin/system");
  await page.getByRole("button", { name: "Run now statistics" }).click();
  await expect(page.getByRole("listitem").filter({ has: page.getByRole("button", { name: "Run now statistics" }) })).toContainText("OK");

  await page.goto(`/admin/analytics/posts/${post.id}?days=7`);
  await expect(page.getByText("1 view in total")).toBeVisible();
  await expect(page.getByText("news.example.com")).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "At least 90% of the article" })).toContainText("100%");
  const chart = page.getByRole("img", { name: /Views per day: 1 view in 7 days/ });
  await chart.focus();
  await page.keyboard.press("End");
  await expect(page.getByRole("status").filter({ hasText: "1 view" })).toBeVisible();

  await page.goto("/admin/analytics?days=7");
  await expect(page.getByTestId("analytics").getByText("Page views", { exact: true })).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "All pages" }).click();
  expect((await download).suggestedFilename()).toBe("pages-last-7-days.csv");

  await page.goto("/admin/feedback");
  const entry = page.getByRole("listitem").filter({ hasText: note });
  await expect(entry.getByRole("link", { name: title })).toBeVisible();
  await entry.getByRole("button", { name: /^Delete/ }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete note" }).click();
  await expect(entry).toHaveCount(0);
});
