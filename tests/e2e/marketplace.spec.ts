import { expect, test } from "@playwright/test";

import { loginAsSuperadmin } from "./helpers";

test("a plugin is added, sold, used and removed", async ({ page }) => {
  const name = `Charts ${Date.now()}`;
  await loginAsSuperadmin(page);
  await page.goto("/admin/plugins");
  await page.getByRole("button", { name: "Add a plugin" }).click();
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Who sees it").selectOption("PUBLIC");
  // Nobody here published it, so this organization has to buy it.
  await page.getByLabel("Publisher").selectOption("");
  await page.getByRole("button", { name: "Add plugin" }).click();

  const plugin = page.getByRole("listitem").filter({ hasText: name });
  await expect(plugin.getByRole("button", { name: "Use it" })).toBeVisible();
  await plugin.getByRole("button", { name: `Price of ${name}` }).click();
  await page.getByLabel("Amount").fill("12.50");
  await page.getByRole("button", { name: "Save price" }).click();

  await plugin.getByRole("button", { name: "Buy for $12.50" }).click();
  // Stripe's page, see support/stand-ins.mjs.
  await expect(page.getByRole("heading", { name })).toBeVisible();
  await expect(page.getByText("1250 usd")).toBeVisible();
  await page.getByRole("button", { name: "Pay" }).click();

  await expect(page).toHaveURL(/\/admin\/plugins\?bought=/);
  await expect(page.getByRole("status").filter({ hasText: `${name} is paid and installed` })).toBeVisible();
  await expect(plugin.getByText("In use")).toBeVisible();

  await page.goto("/admin/marketplace/revenue");
  await expect(page.getByRole("listitem").filter({ hasText: name }).getByText("$12.50")).toBeVisible();

  await page.goto("/admin/plugins");
  await plugin.getByRole("button", { name: "Remove" }).click();
  // What was paid for stays available.
  await expect(plugin.getByRole("button", { name: "Use it" })).toBeVisible();
  await plugin.getByRole("button", { name: `Delete ${name}` }).click();
  await page.getByRole("button", { name: "Delete plugin" }).click();
  await expect(page.getByRole("alertdialog").getByRole("alert")).toContainText("This plugin was sold");
});
