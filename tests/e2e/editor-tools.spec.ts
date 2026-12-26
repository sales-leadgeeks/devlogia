import { expect, test } from "@playwright/test";

import { expectSaved, loginAsWriter, uniquePostName } from "./helpers";

// A real 1x1 PNG.
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADElEQVQImWMwTpsJAAICATMDms/iAAAAAElFTkSuQmCC";

test("writing tools work with the keyboard and can be undone", async ({ page }) => {
  await loginAsWriter(page);
  await page.goto("/admin/posts/new");
  await page.getByLabel("Title", { exact: true }).fill(uniquePostName("Editor Tools"));
  const content = page.getByLabel("Content", { exact: true });

  await content.pressSequentially("fast");
  await content.press("ControlOrMeta+a");
  await content.press("ControlOrMeta+b");
  await expect(content).toHaveValue("**fast**");
  await content.press("ControlOrMeta+z");
  await expect(content).toHaveValue("fast");

  await content.press("End");
  await content.pressSequentially("\n/quo");
  await expect(page.getByRole("option", { name: "Quote" })).toBeVisible();
  await content.press("Enter");
  await content.pressSequentially("wise words");
  await expect(content).toHaveValue("fast\n> wise words");
  await expect(page.getByTestId("word-count")).toHaveText("3 words · 1 min read");

  await page.getByRole("tab", { name: "Preview" }).click();
  await expect(page.locator("blockquote")).toHaveText(/wise words/);
  await page.getByRole("tab", { name: "Write" }).click();
  await expect(content).toHaveValue("fast\n> wise words");

  await page.keyboard.press("ControlOrMeta+s");
  await expectSaved(page);
});

test("images can be pasted and picked from the library", async ({ page }) => {
  await loginAsWriter(page);
  await page.goto("/admin/posts/new");
  await page.getByLabel("Title", { exact: true }).fill(uniquePostName("Editor Images"));
  const content = page.getByLabel("Content", { exact: true });
  await content.fill("Before");

  await content.evaluate((field, data) => {
    const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], "release-diagram.png", { type: "image/png" }));
    field.dispatchEvent(new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }));
  }, PNG);
  await expect(content).toHaveValue(/^Before\n\n!\[release diagram\]\(\/uploads\/[^)]+\)\n$/);

  await page.getByRole("button", { name: "Image", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "Insert an image" });
  await picker.getByLabel("Search your library").fill("release diagram");
  await picker.getByRole("button", { name: "release diagram" }).first().click();
  await picker.getByLabel(/Describe the image/).fill("Steps from commit to deploy");
  await picker.getByRole("button", { name: "Insert image" }).click();
  await expect(content).toHaveValue(/!\[Steps from commit to deploy\]\(\/uploads\//);
  await expect(content).toBeFocused();
});
