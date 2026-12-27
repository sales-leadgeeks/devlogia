import { expect, test } from "@playwright/test";

import { loginAsSuperadmin } from "./auth-helper";

const PASSWORD = "olive-tractor-91";

test("superadmin can invite, update, deactivate and delete users", async ({ page, browser }) => {
  await loginAsSuperadmin(page);
  await page.goto("/admin/users");
  await expect(page.getByTestId("user-management")).toBeVisible();

  const email = `playwright+${Date.now()}@devlogia.test`;
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Role", { exact: true }).selectOption("editor");
  await page.getByRole("button", { name: "Send invite" }).click();
  const dialog = page.getByRole("dialog", { name: `${email} is invited` });
  const link = await dialog.getByLabel("Link").inputValue();
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: email })).toContainText("Editor");

  const context = await browser.newContext();
  const invitee = await context.newPage();
  await invitee.goto(link);
  await invitee.getByLabel("New password").fill(PASSWORD);
  await invitee.getByRole("button", { name: "Create account" }).click();
  await expect(invitee.getByText("Your account is ready.")).toBeVisible();
  await context.close();

  await page.reload();
  const row = page.getByTestId("user-table").getByRole("listitem").filter({ hasText: email });
  await row.getByLabel(`Role for ${email}`).selectOption("writer");
  await row.getByRole("button", { name: `Change Role for ${email}` }).click();
  await expect(page.getByText(/Role updated/i)).toBeVisible();

  await row.getByRole("button", { name: "Deactivate" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Deactivate" }).click();
  await expect(row).toContainText("Inactive");

  await row.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete account" }).click();
  await expect(page.getByText(/User removed/i)).toBeVisible();
  await expect(row).toHaveCount(0);
});
