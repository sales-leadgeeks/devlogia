import { expect, test, type Page } from "@playwright/test";

import { createPostViaApi, loginAsSuperadmin, uniquePostName } from "./helpers";

// The answers come from tests/e2e/support/stand-ins.mjs.

const FIRST = "The cache was invalidated by a release.";
const TEXT = `${FIRST} Afterwards everything was slow for an hour, because every page had to be built again for the first visitor.`;

async function openPost(page: Page, name: string) {
  await loginAsSuperadmin(page);
  const title = uniquePostName(name);
  const { id } = await createPostViaApi(page, { title, slug: `ai-${Date.now()}-${Math.floor(Math.random() * 1e6)}`, contentMdx: TEXT });
  await page.goto(`/admin/posts/${id}`);
  return { id, title };
}

test("a selection is rewritten word by word and changes only when it is accepted", async ({ page }) => {
  await openPost(page, "AI Rewrite");
  const content = page.getByLabel("Content", { exact: true });
  const help = page.getByRole("region", { name: "AI help" });
  await help.getByText("Write and rewrite").click();
  const rewrite = help.getByRole("button", { name: "Make it clearer" });
  // Again and again until the page listens: it is readable before its scripts run.
  await expect(async () => {
    await content.evaluate((field: HTMLTextAreaElement, length) => {
      field.focus();
      field.setSelectionRange(0, 0);
      field.setSelectionRange(0, length);
    }, FIRST.length);
    await expect(rewrite).toBeEnabled({ timeout: 500 });
  }).toPass();
  await rewrite.click();

  // The first words are there while the last ones are still being written.
  await expect(help.getByRole("status")).toHaveText("Writing…");
  await expect(help.getByRole("button", { name: "Stop" })).toBeVisible();
  await expect(help.getByText("It is clearer now.")).toBeVisible();
  await expect(help.getByRole("button", { name: "Replace my text" })).toBeVisible();
  await expect(help.getByRole("listitem").getByText("https://not-in-the-text.example/page")).toBeVisible();
  await expect(help.getByText(/AI tokens this month/)).toBeVisible();
  await expect(content).toHaveValue(TEXT);

  await help.getByRole("button", { name: "Replace my text" }).click();
  await expect(content).toHaveValue(TEXT.replace(FIRST, `${FIRST} It is clearer now. See https://not-in-the-text.example/page.`));
  await content.press("Control+z");
  await expect(content).toHaveValue(TEXT);
});

test("sentences, titles and an outline are offered one by one", async ({ page }) => {
  const post = await openPost(page, "AI Suggestions");
  const content = page.getByLabel("Content", { exact: true });
  const help = page.getByRole("region", { name: "AI help" });

  await help.getByText("Improve sentences").click();
  await help.getByRole("button", { name: "Look for sentences" }).click();
  await help.getByRole("button", { name: "Use this" }).click();
  await expect(content).toHaveValue(/invalidated by a release, said better\. Afterwards/);

  await help.getByText("Title, summary and tags").click();
  await help.getByRole("button", { name: "Suggest", exact: true }).click();
  await help.getByRole("button", { name: "Use this summary" }).click();
  await help.getByRole("button", { name: "Add the tag “ai-tag”" }).click();
  await expect(page.getByLabel("Summary", { exact: true })).toHaveValue("A summary from the AI.");
  await expect(page.getByLabel("Tags")).toHaveValue("ai-tag");
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue(post.title);

  await help.getByText("Outline", { exact: true }).click();
  await help.getByRole("button", { name: "Suggest an outline" }).click();
  await help.getByRole("button", { name: "Add to the end" }).click();
  await expect(content).toHaveValue(new RegExp(`## Why ${post.title}\\n\\n- First point`));
});

test("a translation by the AI fills the form and is saved by a person", async ({ page }) => {
  const post = await openPost(page, "AI Translation");
  await page.goto(`/admin/posts/${post.id}/translations/id`);
  await page.getByRole("button", { name: "Translate with AI" }).click();
  await expect(page.getByText("This translation comes from the AI and is not saved.")).toBeVisible();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue(`[ID] ${post.title}`);
  await expect(page.getByLabel("Content", { exact: true })).toHaveValue(`[ID] ${TEXT}`);
  await expect(page.getByTestId("translation-status")).toHaveText("Not saved yet");
  await page.getByRole("button", { name: "Save translation" }).click();
  await expect(page.getByTestId("translation-status")).toHaveText("Draft");
});

test("administrators see what AI is used for and limit one person", async ({ page }) => {
  await openPost(page, "AI Usage");
  const help = page.getByRole("region", { name: "AI help" });
  await help.getByText("Outline", { exact: true }).click();
  await help.getByRole("button", { name: "Suggest an outline" }).click();
  await expect(help.getByRole("button", { name: "Add to the end" })).toBeVisible();

  await page.goto("/admin/ai-usage");
  await expect(page.getByRole("heading", { name: "AI usage" })).toBeVisible();
  await expect(page.getByRole("region", { name: "What for" })).toContainText("Outlines");
  const viewer = page.getByRole("region", { name: "This month, per person" }).getByRole("listitem").filter({ has: page.getByLabel(/^Tokens per month for .*admin/i) }).first();
  await viewer.getByRole("spinbutton").fill("900000");
  await viewer.getByRole("button", { name: "Save" }).click();
  await expect(viewer).toContainText("of 900,000 tokens");
  await viewer.getByRole("spinbutton").fill("");
  await viewer.getByRole("button", { name: "Save" }).click();
  await expect(viewer).toContainText("of 500,000 tokens");
});
