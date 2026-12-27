import { expect, test } from "@playwright/test";

test("public readers can paginate and filter", async ({ page }) => {
  await page.goto("/blog");
  await expect(page.getByRole("link", { name: "Newer" })).toHaveCount(0);
  await page.getByRole("link", { name: "Older" }).click();
  await expect(page).toHaveURL(/\/blog\/page\/2$/);
  await expect(page.getByText(/^Page 2 of \d+$/)).toBeVisible();
  await page.getByRole("link", { name: "Newer" }).click();
  await expect(page).toHaveURL(/\/blog$/);

  await page.getByRole("searchbox", { name: "Search articles" }).fill("Prisma");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page).toHaveURL(/\/search\?q=Prisma$/);
  await expect(page.getByRole("heading", { level: 2, name: /Prisma/ }).first()).toBeVisible();
  await expect(page.getByRole("heading", { level: 2 }).first().locator("mark")).toHaveText("Prisma");

  await page.getByLabel("Topic").selectOption({ label: "Prisma" });
  await page.getByLabel("Order").selectOption("newest");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/tag=prisma/);
  await expect(page.getByLabel("Topic")).toHaveValue("prisma");
  await expect(page.getByRole("heading", { level: 2, name: /Prisma/ }).first()).toBeVisible();

  await page.getByRole("list").getByRole("link", { name: "Prisma", exact: true }).first().click();
  await expect(page).toHaveURL(/\/blog\/tags\/prisma$/);
  await expect(page.getByRole("heading", { level: 1, name: "Prisma" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Topics");
});

test("a typing error still finds articles, and nothing found says so", async ({ page }) => {
  await page.goto("/search?q=Prsima");
  await expect(page.getByRole("status")).toContainText("These are results for “prisma”.");
  await expect(page.getByRole("heading", { level: 2, name: /Prisma/ }).first()).toBeVisible();

  await page.goto("/search?q=xqzvwkj");
  await expect(page.getByRole("status")).toHaveText("Nothing matches “xqzvwkj”.");
});

test("old addresses of filtered lists still work", async ({ page }) => {
  await page.goto("/blog?q=Prisma");
  await expect(page).toHaveURL(/\/search\?q=Prisma$/);
  await page.goto("/blog?tag=prisma");
  await expect(page).toHaveURL(/\/blog\/tags\/prisma/);
});

test("the search palette works with the keyboard alone", async ({ page }) => {
  await page.goto("/blog");
  await expect(page.getByRole("link", { name: "Older" })).toBeVisible();
  const input = page.getByRole("combobox", { name: "Search articles and pages" });
  // The page is readable before its scripts listen to keys, so a first press can come too early.
  await expect(async () => {
    await page.keyboard.press("Control+k");
    await expect(input).toBeFocused({ timeout: 1_000 });
  }).toPass();
  // Visitors have no use for links into the console.
  await expect(page.getByRole("dialog").getByRole("option", { name: /Posts|Settings|Admin/ })).toHaveCount(0);

  await input.fill("prisma");
  const article = page.getByRole("option", { name: /Prisma/ }).first();
  await expect(article).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/blog\/.*prisma/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
