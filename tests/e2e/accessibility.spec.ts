import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { loginAsSuperadmin } from "./helpers";

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

const PUBLIC_PAGES = [
  "/",
  "/blog",
  "/blog/page/2",
  "/blog/autonomous-agentic-coding-architecture",
  "/blog/tags",
  "/blog/tags/prisma",
  "/blog/archive",
  "/blog/series",
  "/blog/saved",
  "/search?q=prisma",
  "/subscribe",
  "/subscribe/confirm?token=x",
  "/unsubscribe/newsletter",
  "/about",
  "/contact",
  "/cookies",
  "/api-docs",
  "/id",
  "/id/blog",
  "/id/privacy",
  "/developers",
  "/developers/docs/auth",
  "/developers/playground",
  "/developers/submissions",
  "/developers/webhooks/tester",
  "/no-such-page",
  "/admin/login",
  "/admin/forgot-password",
];
const CONSOLE_PAGES = [
  "dashboard", "posts", "posts/new", "reviews", "series", "pages", "pages/new", "comments", "media", "analytics", "ai-usage",
  "feedback", "topics", "newsletter", "system", "import", "users", "audit", "api-keys", "webhooks", "workspaces", "federation", "settings",
  "account", "ai/extensions", "marketplace/revenue", "no-such-page",
].map((path) => `/admin/${path}`);

const VARIANTS = [
  { name: "phone, light", width: 390, colorScheme: "light" },
  { name: "desktop, dark", width: 1440, colorScheme: "dark" },
] as const;

/** Swagger UI brings its own markup, which we cannot change. */
const THIRD_PARTY = ".swagger-ui";

async function problemsOn(page: Page) {
  const { violations } = await new AxeBuilder({ page }).options({ resultTypes: ["violations"] }).withTags(TAGS).exclude(THIRD_PARTY).analyze();
  // Swagger UI also has a <main>, which counts against the page around it.
  const relevant = page.url().endsWith("/playground") ? violations.filter(({ id }) => !id.startsWith("landmark-")) : violations;
  return relevant.flatMap(({ id, nodes }) => nodes.map(({ html }) => `${new URL(page.url()).pathname}: ${id}: ${html.slice(0, 160)}`));
}

for (const { name, width, colorScheme } of VARIANTS) {
  test.describe(name, () => {
    // Animations would be caught half way, with colors nobody sees.
    test.use({ viewport: { width, height: 900 }, colorScheme, contextOptions: { reducedMotion: "reduce" } });

    const checkOneByOne = async (page: Page, paths: readonly string[]) => {
      const problems: string[] = [];
      for (const path of paths) {
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
        problems.push(...(await problemsOn(page)));
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        if (overflow > 0) {
          problems.push(`${path}: ${overflow}px wider than the screen`);
        }
      }
      return problems;
    };

    /** Several tabs share the work, because most of the time goes into waiting for pages. */
    const check = async (page: Page, paths: readonly string[]) => {
      const tabs = [page, await page.context().newPage(), await page.context().newPage()];
      const results = await Promise.all(tabs.map((tab, lane) => checkOneByOne(tab, paths.filter((_, index) => index % tabs.length === lane))));
      expect(results.flat()).toEqual([]);
    };

    test("public pages have no accessibility problems", async ({ page }) => check(page, PUBLIC_PAGES));

    test("console pages have no accessibility problems", async ({ page }) => {
      await loginAsSuperadmin(page);
      await check(page, CONSOLE_PAGES);
    });
  });
}

test("dialogs keep the focus, close with Escape and give the focus back", async ({ page }) => {
  await page.goto("/blog");
  const trigger = page.getByRole("banner").getByRole("link", { name: "Search" });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Search and go to" });
  await expect(dialog.getByRole("combobox")).toBeFocused();
  expect(await problemsOn(page)).toEqual([]);

  for (let step = 0; step < 5; step += 1) {
    await page.keyboard.press("Tab");
    // The browser may stop at its own controls, but never on the page behind the dialog.
    expect(await page.evaluate(() => document.activeElement === document.body || document.activeElement?.closest("dialog") !== null)).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("the first Tab offers to skip the navigation", async ({ page }) => {
  await page.goto("/blog");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to main content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.activeElement?.closest("main") !== null)).toBe(true);
});
