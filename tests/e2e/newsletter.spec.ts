import { expect, test } from "@playwright/test";

import { createPostViaApi, loginAsSuperadmin, uniquePostName } from "./helpers";
import { linkFromEmail } from "./mail";

test("a reader subscribes, gets a new article by email and unsubscribes", async ({ page, browser }) => {
  const email = `reader-${Date.now()}@devlogia.test`;
  await page.goto("/subscribe");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Subscribe" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Check your inbox" })).toBeVisible();

  await page.goto(await linkFromEmail(email, /^Confirm your subscription/));
  await page.getByRole("button", { name: "Confirm subscription" }).click();
  await expect(page.getByText("You are subscribed.")).toBeVisible();

  const context = await browser.newContext();
  const admin = await context.newPage();
  await loginAsSuperadmin(admin);
  const title = uniquePostName("Newsletter Post");
  await createPostViaApi(admin, { title, slug: `newsletter-${Date.now()}`, contentMdx: "News.", status: "PUBLISHED" });
  await admin.goto("/admin/newsletter");
  await expect(admin.getByRole("listitem").filter({ hasText: title })).toContainText("Waiting");
  await admin.goto(`/admin/newsletter?q=${email}`);
  await expect(admin.getByRole("paragraph").filter({ hasText: email })).toBeVisible();

  await admin.goto("/admin/system");
  const start = admin.getByRole("button", { name: "Run now newsletter" });
  const job = admin.getByRole("listitem").filter({ has: start });
  await start.click();
  await expect(job).toContainText("OK");

  await page.goto(await linkFromEmail(email, new RegExp(title), "/blog/"));
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await page.goto(await linkFromEmail(email, new RegExp(title), "/unsubscribe/newsletter"));
  await expect(page.getByText(email)).toBeVisible();
  await page.getByRole("button", { name: "Unsubscribe" }).click();
  await expect(page.getByText("gets no newsletter from us.")).toBeVisible();
  await context.close();
});
