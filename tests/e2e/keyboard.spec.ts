import { expect, test, type Page } from "@playwright/test";

import { createPostViaApi, loginAsSuperadmin, uniquePostName } from "./helpers";

/** What has the focus, and whether something else lies on top of all of it. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const element = document.activeElement as HTMLElement;
    const box = element.getBoundingClientRect();
    const points = [0.1, 0.5, 0.9].flatMap((x) => [0.2, 0.5, 0.8].map((y) => [box.left + box.width * x, box.top + box.height * y]));
    const isVisible = points.some(([x, y]) => {
      const top = document.elementFromPoint(x, y);
      return top !== null && (element.contains(top) || top.contains(element) || (element instanceof HTMLInputElement && element.labels?.[0]?.contains(top)));
    });
    return { name: element.getAttribute("aria-label") ?? element.textContent?.trim().slice(0, 60) ?? "", tag: element.tagName, isVisible };
  });

test("the link that skips the navigation is seen when it has the focus", async ({ page }) => {
  await page.goto("/blog");
  await page.keyboard.press("Tab");
  expect(await focused(page)).toEqual({ name: "Skip to main content", tag: "A", isVisible: true });
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.querySelector("main")!.contains(document.activeElement))).toBe(true);
});

test("nothing covers what has the focus while posts are selected", async ({ page }) => {
  await loginAsSuperadmin(page);
  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }, { width: 320, height: 256 }]) {
    await page.setViewportSize(viewport);
    await page.goto("/admin/posts");
    const first = page.getByRole("checkbox", { name: /^Select / }).nth(1);
    await first.focus();
    await page.keyboard.press("Space");
    await expect(page.getByRole("region", { name: "Actions for selected posts" })).toBeVisible();
    const hidden: string[] = [];
    for (let stop = 0; stop < 30; stop += 1) {
      await page.keyboard.press("Tab");
      const { name, tag, isVisible } = await focused(page);
      if (tag !== "BODY" && !isVisible) {
        hidden.push(name);
      }
    }
    expect(hidden, `${viewport.width}x${viewport.height}`).toEqual([]);
  }
});

test("a role changes with the button, not with every arrow key", async ({ page }) => {
  await loginAsSuperadmin(page);
  await page.goto("/admin/users?q=viewer@devlogia.test");
  const role = page.getByLabel("Role for viewer@devlogia.test");
  if ((await role.inputValue()) !== "viewer") {
    // Left behind by a run that stopped half way.
    await role.selectOption("viewer");
    await page.getByRole("button", { name: "Change Role for viewer@devlogia.test" }).click();
    await page.waitForResponse((response) => response.request().method() === "PATCH");
    await page.reload();
  }
  const requests: string[] = [];
  page.on("request", (request) => request.method() === "PATCH" && requests.push(request.url()));
  // Before the scripts run, a choice does not count.
  await page.waitForLoadState("networkidle");
  await role.focus();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(role).toHaveValue("editor");
  await expect(role).toBeFocused();
  expect(requests).toEqual([]);

  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByText("viewer@devlogia.test is now Editor.")).toBeVisible();
  expect(requests).toHaveLength(1);
  const change = page.getByRole("button", { name: "Change Role for viewer@devlogia.test" });
  await expect(change).toHaveCount(0);
  await expect(role).toBeFocused();
  await role.selectOption("viewer");
  await change.click();
  await expect(page.getByText("viewer@devlogia.test is now Viewer.")).toBeVisible();
});

test("messages that appear while a dialog is open are part of it", async ({ page }) => {
  await loginAsSuperadmin(page);
  const post = await createPostViaApi(page, { title: uniquePostName("Dialog"), slug: `dialog-${Date.now()}`, contentMdx: "Text." });
  await page.goto(`/admin/posts/${post.id}`);
  await page.route(`**/api/admin/posts/${post.id}`, (route) => (route.request().method() === "PATCH" ? route.fulfill({ status: 409, json: { error: "This post changed since you opened it." } }) : route.continue()));
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Publish this post" });
  await dialog.getByRole("checkbox", { name: /without a review/i }).check();
  await dialog.getByRole("button", { name: "Publish now" }).focus();
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("status")).toContainText("This post changed since you opened it.");
  await expect(dialog.getByRole("button", { name: "Publish now" })).toBeFocused();
});

test("after a deletion the focus stays near", async ({ page }) => {
  await loginAsSuperadmin(page);
  await page.goto("/admin/api-keys");
  const name = uniquePostName("Key");
  await page.getByRole("button", { name: "Issue a key" }).click();
  const dialog = page.getByRole("dialog", { name: "Issue an API key" });
  await dialog.getByLabel("What is it for?").fill(name);
  await dialog.getByRole("checkbox", { name: /Read Posts/ }).check();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alertdialog", { name: `Key for “${name}”` })).toBeVisible();
  await page.getByRole("button", { name: "I have stored it" }).click();
  const revoke = page.getByRole("button", { name: `Revoke ${name}` });
  await revoke.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("alertdialog").getByRole("button", { name: "Revoke key" }).focus();
  await page.keyboard.press("Enter");
  await expect(revoke).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.querySelector("main")!.contains(document.activeElement))).toBe(true);
});

test("a long list can be worked through without starting again after every decision", async ({ page }) => {
  await loginAsSuperadmin(page);
  const post = await createPostViaApi(page, { title: uniquePostName("Queue"), slug: `queue-${Date.now()}`, contentMdx: "Text.", status: "PUBLISHED" });
  const word = `queue${Date.now()}`;
  for (const number of [1, 2, 3, 4]) {
    const response = await page.request.post(`/api/posts/${post.id}/comments`, {
      data: { authorName: `Reader ${number}`, authorEmail: `reader${number}@devlogia.test`, content: `${word} number ${number}`, parentId: null, notifyReplies: false, website: "", elapsedMs: 60_000 },
    });
    expect(response.ok()).toBe(true);
  }
  await page.goto(`/admin/comments?q=${word}`);
  const entries = page.getByRole("main").getByRole("listitem").filter({ hasText: word });
  await expect(entries).toHaveCount(4);
  const nameOf = async (index: number) => /Reader \d/.exec((await entries.nth(index).textContent()) ?? "")![0];
  const [following, before] = [await nameOf(2), await nameOf(0)];
  await entries.nth(1).getByRole("button", { name: /Approve/ }).focus();
  await page.keyboard.press("Enter");
  await expect(entries).toHaveCount(3);
  await expect(entries.nth(1)).toBeFocused();
  expect(await nameOf(1)).toBe(following);
  await page.keyboard.press("Tab");
  expect(await entries.nth(1).evaluate((entry) => entry.contains(document.activeElement))).toBe(true);
  expect(before).not.toBe(following);
});

test("a wide table scrolls on its own and leaves the page alone", async ({ page }) => {
  await loginAsSuperadmin(page);
  const cells = (text: string) => `| ${Array.from({ length: 7 }, (_, index) => `${text}${index}`).join(" | ")} |`;
  const post = await createPostViaApi(page, {
    title: uniquePostName("Table"),
    slug: `table-${Date.now()}`,
    contentMdx: ["## One", "", cells("Column"), cells("--- ").replace(/\d/g, ""), cells("https://example.com/a-long-address/"), "", "## Two", "", "Text"].join("\n"),
    status: "PUBLISHED",
  });
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/blog/${post.slug}`);
    const table = page.getByRole("region", { name: "Table" });
    await expect(table).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await table.focus();
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => table.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  }
});

test("the palette shows what is selected, and phone menus close behind the focus", async ({ page }) => {
  await loginAsSuperadmin(page);
  await page.setViewportSize({ width: 1280, height: 500 });
  await page.goto("/admin/dashboard");
  await page.getByRole("link", { name: "Search" }).first().click();
  await expect(page.getByRole("combobox")).toBeFocused();
  for (let step = 0; step < 14; step += 1) {
    await page.keyboard.press("ArrowDown");
  }
  await expect(page.getByRole("option", { selected: true })).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Menu" }).click();
  await page.locator("#console-menu").getByRole("button", { name: "Sign out" }).focus();
  await page.keyboard.press("Tab");
  await expect(page.locator("#console-menu")).toHaveCount(0);

  await page.setViewportSize({ width: 320, height: 256 });
  await page.goto("/blog");
  await page.getByRole("button", { name: "Open main menu" }).click();
  const last = page.locator("#mobile-menu").getByRole("link").last();
  await last.focus();
  await expect(last).toBeInViewport({ ratio: 0.9 });
});

test("a form that was sent hands the focus to its answer", async ({ page }) => {
  await page.goto("/subscribe");
  await page.getByLabel("Email address").fill(`keyboard-${Date.now()}@devlogia.test`);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "Check your inbox" })).toBeFocused();
});
