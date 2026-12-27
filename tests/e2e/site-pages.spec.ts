import { expect, test } from "@playwright/test";

import { loginAsSuperadmin } from "./helpers";
import { linkFromEmail } from "./mail";

test("every link in the header and the footer leads somewhere", async ({ page, request }) => {
  for (const start of ["/", "/id"]) {
    await page.goto(start);
    const links = await page
      .locator("header a, footer a")
      .evaluateAll((elements) => [...new Set(elements.map((element) => (element as HTMLAnchorElement).href))]);
    expect(links.length).toBeGreaterThan(12);
    for (const link of links) {
      expect((await request.get(link)).status(), link).toBe(200);
    }
  }
});

test("the legal pages say that they are templates and stay out of search engines", async ({ page }) => {
  for (const [path, note] of [
    ["/privacy", "This is a template."],
    ["/id/terms", "Ini adalah templat."],
  ]) {
    await page.goto(path);
    await expect(page.getByRole("note")).toContainText(note);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  }
});

test("an editor turns a template into a page of their own", async ({ page }) => {
  await loginAsSuperadmin(page);
  await page.goto("/admin/pages/new?template=terms");
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Terms of use");
  await expect(page.getByLabel("Slug")).toHaveValue("terms");
  await expect(page.getByLabel("Content", { exact: true })).toHaveValue(/Name or company/);
});

test("a visitor writes to the site", async ({ page }) => {
  const inbox = `inbox-${Date.now()}@devlogia.test`;
  await loginAsSuperadmin(page);
  await page.goto("/admin/settings");
  await page.getByLabel("Send messages to").fill(inbox);
  await page.getByRole("button", { name: "Save contact settings" }).click();
  await expect(page.getByText("Contact settings saved")).toBeVisible();

  await page.goto("/contact");
  await page.getByLabel("Your name").fill("Rina");
  await page.getByLabel("Your email address").fill("rina@example.com");
  await page.getByLabel("Message").fill("Hello, please look at http://localhost:3001/blog again.");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByRole("status").filter({ hasText: "rina@example.com" })).toBeVisible();
  expect(await linkFromEmail(inbox, /^Message from Rina$/)).toBe("/blog");
});
