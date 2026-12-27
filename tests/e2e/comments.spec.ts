import { expect, test } from "@playwright/test";

import { APP_BASE_URL, createPostViaApi, loginAsSuperadmin, uniquePostName } from "./helpers";

test("a comment appears after a moderator approved it, and can be answered", async ({ page, browser }) => {
  await loginAsSuperadmin(page);
  const post = await createPostViaApi(page, {
    title: uniquePostName("Discussion"),
    slug: `discussion-${Date.now()}`,
    summary: "For comments.",
    contentMdx: "What do you think?",
    status: "PUBLISHED",
  });
  const context = await browser.newContext({ baseURL: APP_BASE_URL });
  const reader = await context.newPage();
  const text = `A helpful thought ${Date.now()}`;

  try {
    await reader.goto(`/blog/${post.slug}`);
    await expect(reader.getByText("No comments yet. Start the discussion.")).toBeVisible();
    await reader.getByLabel("Name").fill("Ada");
    await reader.getByLabel("Email", { exact: true }).fill("ada@example.com");
    await reader.getByLabel("Comment", { exact: true }).fill(text);
    await reader.waitForTimeout(2100); // Faster than this looks like a program.
    await reader.getByRole("button", { name: "Send comment" }).click();
    await expect(reader.getByText("Your comment appears once it has been approved.")).toBeVisible();
    await expect(reader.getByText(text)).toHaveCount(0);

    await page.goto("/admin/comments");
    const item = page.getByRole("listitem").filter({ hasText: text });
    await item.getByRole("button", { name: "Approve" }).click();
    await expect(item).toHaveCount(0);

    await reader.reload();
    await expect(reader.getByRole("region", { name: /Discussion/ }).getByRole("article").filter({ hasText: text })).toBeVisible();
    await reader.getByRole("button", { name: "Reply to Ada" }).click();
    await expect(reader.getByRole("heading", { name: "Reply to Ada" })).toBeFocused();
  } finally {
    await context.close();
  }
});
