import { expect, test } from "@playwright/test";

import { createPostViaApi, loginAsSuperadmin, loginAsWriter, uniquePostName } from "./helpers";

test("a team sees who is writing, and the editor says who else is there", async ({ page, browser }) => {
  await loginAsSuperadmin(page);
  await page.goto("/admin/workspaces");
  const name = `Team ${Date.now()}`;
  await page.getByLabel("New workspace").fill(name);
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await page.getByLabel("Add somebody who has an account").fill(process.env.SEED_WRITER_EMAIL ?? "writer@devlogia.test");
  await page.getByRole("button", { name: "Add" }).click();
  const members = page.getByRole("region", { name: "Members" }).getByRole("listitem");
  await expect(members).toHaveCount(2);
  const team = page.url();

  const writer = await (await browser.newContext()).newPage();
  await loginAsWriter(writer);
  const post = await createPostViaApi(writer, { title: uniquePostName("Shared"), slug: `shared-${Date.now()}`, contentMdx: "Text" });
  await writer.goto(`/admin/posts/${post.id}`);
  await writer.getByLabel("Content", { exact: true }).fill("Text that is being written");

  await page.goto(`/admin/posts/${post.id}`);
  await expect(page.getByText(/is changing this right now/)).toBeVisible();
  await page.goto(team);
  await expect(members.filter({ hasText: "writer@devlogia.test" }).getByText("Writing now")).toBeVisible({ timeout: 40_000 });

  // Members see their team, but cannot change it.
  await writer.goto(team);
  await expect(writer.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(writer.getByRole("button", { name: "Delete workspace" })).toHaveCount(0);

  await page.getByRole("button", { name: "Delete workspace" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete workspace" }).click();
  await expect(page).toHaveURL(/\/admin\/workspaces$/);
  await writer.reload();
  await expect(writer.getByRole("heading", { level: 1, name })).toHaveCount(0);
  await writer.context().close();
});
