import { expect, test, type Locator } from "@playwright/test";

import { createPostViaApi, expectSaved, fillLogin, loginAsSuperadmin, loginAsWriter, uniquePostName } from "./helpers";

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
  // Without a click, the next words go where the picture is.
  await page.keyboard.type("And on it goes");
  await expect(content).toHaveValue(/\/uploads\/[^)]+\)\nAnd on it goes/);
  await expect(content).toBeFocused();
});

test("the preview shows code, pictures and boxes the way readers see them", async ({ page }) => {
  await loginAsSuperadmin(page);
  const post = await createPostViaApi(page, {
    title: uniquePostName("Preview"),
    slug: `preview-${Date.now()}`,
    contentMdx:
      'One<br>two, and `Array<string>`.\n\n```js\nconsole.log("hello from the sample");\n```\n\n![A <small> picture](/og-default.png)\n\n<Callout type="warning" title="Careful">\nThis stays.\n</Callout>\n\n```\nno language\n```',
    status: "PUBLISHED",
  });
  const check = async (place: Locator) => {
    await expect(place.getByRole("region", { name: "Code, js" })).toContainText("hello from the sample");
    await expect(place.getByRole("img", { name: "A <small> picture" })).toBeVisible();
    await expect(place.getByRole("note")).toContainText("Careful");
    await expect(place.getByRole("note")).toContainText("This stays.");
  };
  await page.goto(`/admin/posts/${post.id}`);
  await page.getByRole("tab", { name: "Preview" }).click();
  await check(page.getByRole("main"));

  await page.goto(`/blog/${post.slug}`);
  await check(page.getByRole("article").first());
});

test("words typed while a picture is uploaded stay, also with the preview open", async ({ page }) => {
  await loginAsWriter(page);
  await page.goto("/admin/posts/new");
  await page.getByLabel("Title", { exact: true }).fill(uniquePostName("Slow Upload"));
  const content = page.getByLabel("Content", { exact: true });
  await content.fill("Before");
  let finish = () => {};
  const isTyped = new Promise<void>((resolve) => (finish = resolve));
  await page.route("**/api/uploadthing", async (route) => {
    await isTyped;
    await route.continue();
  });
  await content.evaluate((field, data) => {
    const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], "slow.png", { type: "image/png" }));
    field.dispatchEvent(new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }));
  }, PNG);
  await content.press("End");
  await content.pressSequentially(" and everything written meanwhile");
  await page.getByRole("tab", { name: "Preview" }).click();
  await expect(page.getByRole("tab", { name: "Preview" })).toHaveAttribute("aria-selected", "true");
  finish();
  await expect(page.getByText("Uploading image…")).toHaveCount(0);
  await page.getByRole("tab", { name: "Write" }).click();
  await expect(content).toHaveValue(/^Before and everything written meanwhile\n\n!\[slow\]\(\/uploads\/[^)]+\)\n$/);
});

test("the preview shows everything an article can have", async ({ page }) => {
  await loginAsWriter(page);
  await page.goto("/admin/posts/new");
  await page.getByLabel("Content", { exact: true }).fill(
    ["| Tool | Use |", "| --- | --- |", "| Hammer | Nails |", "", "```js", "run();", "```", "", '<Callout type="warning">Careful</Callout>', "", "- [x] Done", "", "Text[^1]", "", "[^1]: A source"].join("\n"),
  );
  await page.getByRole("tab", { name: "Preview" }).click();
  await expect(page.getByRole("region", { name: "Table" }).getByRole("cell", { name: "Hammer" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Code, js" })).toContainText("run();");
  await expect(page.getByRole("note")).toHaveText("Careful");
  await expect(page.getByRole("checkbox", { name: "Done" })).toBeChecked();
  await expect(page.getByText("A source")).toBeVisible();
});

test("text survives a lost session, and the notice leads back to it", async ({ page, context }) => {
  await loginAsSuperadmin(page);
  const post = await createPostViaApi(page, { title: uniquePostName("Session"), slug: `session-${Date.now()}`, contentMdx: "Before.", status: "PUBLISHED" });
  await page.goto(`/admin/posts/${post.id}`);
  const content = page.getByLabel("Content", { exact: true });
  await content.fill("Before.\n\nWritten while the session ended.");
  await context.clearCookies();
  await page.getByRole("button", { name: "Update post" }).click();
  await expect(page.getByRole("status").filter({ hasText: "You were signed out. Your changes are kept in this browser." })).toBeVisible();
  await page.getByRole("link", { name: "Sign in again" }).click();
  await fillLogin(page);
  await expect(page).toHaveURL(new RegExp(`/admin/posts/${post.id}$`));
  await page.getByRole("button", { name: "Restore changes" }).click();
  await expect(content).toHaveValue(/Written while the session ended/);
});

test("a translation that was not saved comes back", async ({ page }) => {
  await loginAsSuperadmin(page);
  const post = await createPostViaApi(page, { title: uniquePostName("Translated"), slug: `translated-${Date.now()}`, contentMdx: "Text.", status: "PUBLISHED" });
  const address = `/admin/posts/${post.id}/translations/id`;
  await page.goto(address);
  await page.getByLabel("Title", { exact: true }).fill("Judul yang belum disimpan");
  await expect(page.getByText("You have unsaved changes.")).toBeVisible();
  // A link inside the console asks no question.
  await page.getByRole("main").getByRole("link", { name: post.title }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/posts/${post.id}$`));
  await page.goto(address);
  await page.getByRole("button", { name: "Restore changes" }).click();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Judul yang belum disimpan");
});

test("a translation that somebody saved meanwhile is not overwritten without a question", async ({ page }) => {
  await loginAsSuperadmin(page);
  const post = await createPostViaApi(page, { title: uniquePostName("Shared"), slug: `shared-${Date.now()}`, contentMdx: "Text.", status: "PUBLISHED" });
  const address = `/admin/posts/${post.id}/translations/id`;
  await page.goto(address);
  const title = page.getByLabel("Title", { exact: true });
  const content = page.getByLabel("Content", { exact: true });
  await title.fill("Judul saya");
  await content.fill("Teks saya");
  await expect(page.getByText("You have unsaved changes.")).toBeVisible();

  const other = await page.context().newPage();
  await other.goto(address);
  await other.getByLabel("Title", { exact: true }).fill("Judul rekan");
  await other.getByLabel("Content", { exact: true }).fill("Teks rekan");
  await other.getByRole("button", { name: "Save translation" }).click();
  await expect(other.getByText("Translation saved")).toBeVisible();

  await page.getByRole("button", { name: "Save translation" }).click();
  await expect(page.getByText("Load the page again to see it.")).toBeVisible();
  await page.reload();
  await expect(title).toHaveValue("Judul rekan");
  await page.getByRole("button", { name: "Restore changes" }).click();
  await expect(title).toHaveValue("Judul saya");
  const question = page.getByRole("alert").filter({ hasText: "This translation was changed after you wrote this" });
  const notice = question.locator("..");
  await expect(notice).toContainText("Teks rekan");
  await expect(page.getByRole("button", { name: "Save translation" })).toBeDisabled();

  // The answer is still open after a reload.
  await page.reload();
  await page.getByRole("button", { name: "Restore changes" }).click();
  await expect(question).toBeVisible();
  await notice.getByRole("button", { name: "Go on with my version" }).click();
  await expect(question).toBeHidden();
  await page.getByRole("button", { name: "Save translation" }).click();
  await expect(page.getByText("Translation saved")).toBeVisible();
  await page.reload();
  await expect(title).toHaveValue("Judul saya");
});
