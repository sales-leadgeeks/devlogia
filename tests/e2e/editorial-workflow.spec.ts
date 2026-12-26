import { expect, test, type Page } from "@playwright/test";

import { APP_BASE_URL, expectSaved, loginAs, loginAsWriter } from "./helpers";

const EDITOR = {
  email: process.env.SEED_EDITOR_EMAIL ?? "editor@devlogia.test",
  password: process.env.SEED_EDITOR_PASSWORD ?? "editor123",
};

const status = (page: Page) => page.getByTestId("post-status");

test("a post goes from a writer through a review to readers", async ({ page, browser }) => {
  const editorContext = await browser.newContext({ baseURL: APP_BASE_URL });
  const editorPage = await editorContext.newPage();
  const title = `Reviewed Post ${Date.now()}`;

  try {
    await loginAsWriter(page);
    await page.goto("/admin/posts/new");
    await page.getByLabel("Title", { exact: true }).fill(title);
    await page.getByLabel("Content", { exact: true }).fill("A first version.");
    await expectSaved(page);
    const slug = await page.getByLabel("Slug").inputValue();
    await page.getByRole("button", { name: "Submit for review" }).click();
    await expect(status(page)).toHaveText("In review");

    // The editor sends it back with a note.
    await loginAs(editorPage, EDITOR);
    await editorPage.goto("/admin/reviews");
    const item = editorPage.getByRole("listitem").filter({ hasText: title });
    await item.getByRole("button", { name: "Request changes" }).click();
    await editorPage.getByLabel("What should change?").fill("Please add a second paragraph.");
    await editorPage.getByRole("button", { name: "Send feedback" }).click();
    await expect(item).toContainText("Changes requested");

    // The writer reads it, changes the text and submits again.
    await page.reload();
    await expect(page.getByText("Please add a second paragraph.")).toBeVisible();
    await page.getByLabel("Content", { exact: true }).fill("A first version.\n\nWith a second paragraph.");
    await page.getByRole("button", { name: "Submit for review" }).click();
    await expect(status(page)).toHaveText("In review");

    await editorPage.reload();
    await item.getByRole("button", { name: "Approve" }).click();
    await expect(item).toContainText("Approved");
    await item.getByRole("button", { name: "Publish", exact: true }).click();
    await editorPage.getByRole("button", { name: "Publish now" }).click();
    await expect(item).toHaveCount(0);

    await page.goto(`/blog/${slug}`);
    await expect(page.getByText("With a second paragraph.")).toBeVisible();

    // The writer can still read it in the console, but not change it.
    await page.goto("/admin/posts");
    await page.getByRole("link", { name: title }).click();
    await expect(page.getByText("This post is live. Ask an editor to change it.")).toBeVisible();
    await expect(page.getByLabel("Title", { exact: true })).toBeDisabled();
  } finally {
    await editorContext.close();
  }
});

test("two tabs cannot overwrite each other", async ({ page, context }) => {
  await loginAsWriter(page);
  await page.goto("/admin/posts/new");
  await page.getByLabel("Title", { exact: true }).fill(`Two Tabs ${Date.now()}`);
  await page.getByLabel("Content", { exact: true }).fill("Shared start.");
  await expectSaved(page);

  const second = await context.newPage();
  await second.goto(page.url());
  await second.getByLabel("Content", { exact: true }).fill("Shared start.\n\nFrom the second tab.");
  await expectSaved(second);

  await page.getByLabel("Content", { exact: true }).fill("Shared start.\n\nFrom the first tab.");
  await expect(page.getByText("Somebody else changed this post")).toBeVisible();
  await page.getByRole("button", { name: "Compare and combine" }).click();
  const dialog = page.getByRole("dialog", { name: "Combine both versions" });
  await expect(dialog.getByRole("list", { name: "Changed lines" })).toContainText("From the second tab.");
  await dialog.getByLabel("My version of the content").fill("Shared start.\n\nFrom both tabs.");
  await dialog.getByRole("button", { name: "Continue with this version" }).click();
  await expectSaved(page);

  await second.reload();
  await expect(second.getByLabel("Content", { exact: true })).toHaveValue("Shared start.\n\nFrom both tabs.");
});
