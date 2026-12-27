import { readFileSync } from "node:fs";

import { expect, test } from "@playwright/test";

import { createPostViaApi, loginAs, loginAsSuperadmin, uniquePostName } from "./helpers";

test("a writer downloads their data, deletes their account, and their article stays without a name", async ({ page, browser }) => {
  const [email, password, name] = [`leaving-${Date.now()}@devlogia.test`, "copper-lantern-27", `Leaving Writer ${Date.now()}`];
  await loginAsSuperadmin(page);
  const invite = await (await page.request.post("/api/admin/invites", { data: { email, role: "writer" } })).json();
  const token = new URL(invite.url).searchParams.get("token");
  expect((await page.request.post("/api/account/invites/accept", { data: { token, password, name } })).status()).toBe(201);

  const context = await browser.newContext();
  const writer = await context.newPage();
  await loginAs(writer, { email, password });
  const title = uniquePostName("Left Behind");
  const { slug, id } = await createPostViaApi(writer, { title, slug: `left-${Date.now()}`, contentMdx: "Words that stay.", status: "DRAFT" });
  expect((await page.request.post(`/api/admin/posts/${id}/review`, { data: { action: "publish", override: true } })).ok()).toBe(true);
  await page.goto(`/blog/${slug}`);
  await expect(page.getByText(name).first()).toBeVisible();

  await writer.goto("/admin/account");
  const download = writer.waitForEvent("download");
  await writer.getByRole("link", { name: "Download my data" }).click();
  const file = JSON.parse(readFileSync(await (await download).path(), "utf8"));
  expect(file).toMatchObject({ account: { email, name }, data: { posts: [{ title }] } });

  await writer.getByRole("button", { name: "Delete my account" }).click();
  const dialog = writer.getByRole("alertdialog");
  await expect(dialog.getByText("Your article stays on the site without your name")).toBeVisible();
  await dialog.getByLabel("Password").fill("not my password");
  await dialog.getByRole("button", { name: "Delete my account" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("The password is not right");
  await dialog.getByLabel("Password").fill(password);
  await dialog.getByRole("button", { name: "Delete my account" }).click();
  await expect(writer).toHaveURL(/3001\/$/);
  await writer.goto("/admin/dashboard");
  await expect(writer).toHaveURL(/\/admin\/login/);

  await page.goto(`/blog/${slug}`);
  await expect(page.getByText("Words that stay.")).toBeVisible();
  await expect(page.getByText(name)).toHaveCount(0);
  await page.goto(`/admin/users?q=${encodeURIComponent(email)}`);
  await expect(page.getByText(email, { exact: true })).toHaveCount(0);
  await context.close();
});
