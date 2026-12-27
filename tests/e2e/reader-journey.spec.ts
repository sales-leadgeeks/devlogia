import { devices, expect, test } from "@playwright/test";

import { APP_BASE_URL, createPostViaApi, loginAsSuperadmin, uniquePostName } from "./helpers";
import { linkFromEmail } from "./mail";

const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices["Pixel 7"];
const phone = { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch };

test("a reader finds an article on a phone, reacts, keeps it, and stays in touch", async ({ page: admin, browser }) => {
  const word = `quokka${Date.now()}`;
  const title = uniquePostName(`About ${word}`);
  await loginAsSuperadmin(admin);
  const part = (name: string) =>
    createPostViaApi(admin, { title: `${name} ${title}`, slug: `${name.toLowerCase()}-${word}`, summary: "A short animal.", contentMdx: "## Where they live\n\nOn an island.\n\n## What they eat\n\nLeaves.", status: "PUBLISHED" });
  await part("First");
  await part("Second");

  const context = await browser.newContext({ ...phone, baseURL: APP_BASE_URL });
  const page = await context.newPage();
  try {
    await page.goto("/");
    // A link to the search page. Once the scripts are there, it opens the palette instead.
    await page.waitForLoadState("networkidle");
    await page.getByRole("banner").getByRole("link", { name: "Search" }).click();
    const palette = page.getByRole("dialog");
    await palette.getByRole("combobox").fill(word);
    await palette.getByRole("option", { name: new RegExp(`First ${title}`) }).click();
    await expect(page.getByRole("heading", { level: 1, name: `First ${title}` })).toBeVisible();

    // Reactions are counted for everybody.
    const heart = page.getByRole("button", { name: /^Love/ });
    const saved = page.waitForResponse((response) => response.url().endsWith("/reactions") && response.request().method() === "POST");
    await heart.click();
    await expect(heart).toContainText("1");
    expect((await saved).status()).toBe(200);
    await page.reload();
    await expect(heart).toContainText("1");

    await page.getByRole("button", { name: "Save article" }).click();
    await expect(page.getByRole("button", { name: /^Saved, remove/ })).toBeVisible();
    await page.goto("/blog/saved");
    const entry = page.getByRole("link", { name: `First ${title}` }).first();
    await expect(entry).toBeVisible();
    await entry.click();

    await page.getByLabel("Your feedback").fill("Tell us more about their habits, please.");
    await page.getByRole("button", { name: "Send feedback" }).click();
    await expect(page.getByText("The author gets your note.")).toBeVisible();

    const email = `reader-${word}@devlogia.test`;
    await page.getByRole("contentinfo").getByRole("link", { name: "Newsletter" }).click();
    await page.getByLabel("Email address").fill(email);
    await page.getByRole("button", { name: "Subscribe" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Check your inbox" })).toBeVisible();
    await page.goto(await linkFromEmail(email, /^Confirm your subscription/));
    await page.getByRole("button", { name: "Confirm subscription" }).click();
    await expect(page.getByText("You are subscribed.")).toBeVisible();

    // Nothing sticks out of the screen on the way.
    for (const path of ["/blog", `/blog/first-${word}`, `/search?q=${word}`]) {
      await page.goto(path);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0);
    }
    await expect(page.getByRole("link", { name: new RegExp(title) })).toHaveCount(2);
  } finally {
    await context.close();
  }
  await admin.goto("/admin/feedback");
  await expect(admin.getByText("Tell us more about their habits, please.").first()).toBeVisible();
});
