import { expect, test, type Page } from "@playwright/test";

import { currentStep, totpCode } from "../../src/lib/account/totp";
import { APP_BASE_URL, loginAsSuperadmin } from "./helpers";
import { linkFromEmail } from "./mail";

const PASSWORD = "olive-tractor-91";
const NEW_PASSWORD = "copper-lantern-27";

async function fillLogin(page: Page, email: string, password: string) {
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** Codes work once, so each step of the test waits for one that was not used yet. */
let lastStep = 0;
async function freshCode(page: Page, secret: string) {
  while (currentStep() + 1 <= lastStep) {
    await page.waitForTimeout(1000);
  }
  lastStep = Math.max(currentStep(), lastStep + 1);
  return totpCode(secret, lastStep);
}

test("an invited person joins, secures the account and recovers it", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const email = `invitee-${Date.now()}@devlogia.test`;
  const context = await browser.newContext({ baseURL: APP_BASE_URL });
  const member = await context.newPage();

  try {
    await loginAsSuperadmin(page);
    await page.goto("/admin/users");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Role", { exact: true }).selectOption("writer");
    await page.getByRole("button", { name: "Send invite" }).click();
    await expect(page.getByRole("dialog", { name: `${email} is invited` })).toBeVisible();

    // Join.
    const invite = await linkFromEmail(email, /invited you/);
    await member.goto(invite);
    await member.getByLabel("Your name").fill("Ada Lovelace");
    await member.getByLabel("New password").fill("password1234");
    await expect(member.getByText(/first ones an attacker tries/)).toBeVisible();
    await member.getByLabel("New password").fill(PASSWORD);
    await member.getByRole("button", { name: "Create account" }).click();
    await expect(member.getByText("Your account is ready.")).toBeVisible();
    await fillLogin(member, email, PASSWORD);
    await expect(member).toHaveURL(/\/admin\/dashboard/);
    await member.goto(invite);
    await expect(member.getByRole("heading", { name: "This link does not work any more" })).toBeVisible();

    // Turn on two-factor authentication.
    await member.goto("/admin/account");
    await member.getByRole("button", { name: "Set up" }).click();
    await member.getByLabel("Your password").fill(PASSWORD);
    await member.getByRole("button", { name: "Continue" }).click();
    const secret = (await member.getByTestId("mfa-secret").innerText()).replaceAll(" ", "");
    await expect(member.getByRole("img", { name: /QR code/ })).toBeVisible();
    await member.getByLabel("Code from the app").fill(await freshCode(member, secret));
    await member.getByRole("button", { name: "Turn on" }).click();
    const codes = member.getByRole("list", { name: "Recovery codes" }).getByRole("listitem");
    await expect(codes).toHaveCount(10);
    const recoveryCode = await codes.first().innerText();
    await member.getByRole("button", { name: "I saved them" }).click();
    await expect(member.getByText("10 of 10 recovery codes left")).toBeVisible();

    // Sign in with a code, then with a recovery code.
    await member.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(member).toHaveURL(/\/admin\/login/);
    await fillLogin(member, email, PASSWORD);
    await member.getByLabel("Code").fill("000000");
    await member.getByRole("button", { name: "Continue" }).click();
    await expect(member.getByRole("alert").first()).toContainText("not right");
    await member.getByLabel("Code").fill(recoveryCode);
    await member.getByRole("button", { name: "Continue" }).click();
    await expect(member).toHaveURL(/\/admin\/dashboard/);

    // Forget the password on another device. The session above ends.
    await page.context().clearCookies();
    await page.goto("/admin/login");
    await page.getByRole("link", { name: "Forgot password?" }).click();
    await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
    await page.getByLabel("Email").fill(email);
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(page.getByText(/an email with a link is on its way/)).toBeVisible();
    await page.goto(await linkFromEmail(email, /Reset your/));
    await page.getByLabel("New password").fill(NEW_PASSWORD);
    await page.getByRole("button", { name: "Save password" }).click();
    await expect(page.getByText("Your password was changed.")).toBeVisible();

    await member.goto("/admin/posts");
    await expect(member).toHaveURL(/\/admin\/login/);
    await fillLogin(member, email, NEW_PASSWORD);
    await member.getByLabel("Code").fill(await freshCode(member, secret));
    await member.getByRole("button", { name: "Continue" }).click();
    await expect(member).toHaveURL(/\/admin\/dashboard/);
  } finally {
    await context.close();
  }
});

test("signing out everywhere ends the session on other devices", async ({ page, browser }) => {
  const email = `devices-${Date.now()}@devlogia.test`;
  const contexts = [await browser.newContext({ baseURL: APP_BASE_URL }), await browser.newContext({ baseURL: APP_BASE_URL })];
  const [laptop, phone] = [await contexts[0].newPage(), await contexts[1].newPage()];

  try {
    await loginAsSuperadmin(page);
    await page.goto("/admin/users");
    await page.getByLabel("Email").fill(email);
    await page.getByRole("button", { name: "Send invite" }).click();
    await laptop.goto(await linkFromEmail(email, /invited you/));
    await laptop.getByLabel("New password").fill(PASSWORD);
    await laptop.getByRole("button", { name: "Create account" }).click();
    await expect(laptop.getByText("Your account is ready.")).toBeVisible();

    for (const device of [laptop, phone]) {
      await fillLogin(device, email, PASSWORD);
      await expect(device).toHaveURL(/\/admin\/dashboard/);
    }
    await laptop.goto("/admin/account");
    await expect(laptop.getByText("This device")).toHaveCount(1);
    await expect(laptop.getByRole("button", { name: /^Sign out Chrome/ })).toHaveCount(1);
    await laptop.getByRole("button", { name: "Sign out everywhere" }).click();
    await laptop.getByRole("alertdialog").getByRole("button", { name: "Sign out everywhere" }).click();
    await expect(laptop).toHaveURL(/\/admin\/login/);

    await phone.goto("/admin/posts");
    await expect(phone).toHaveURL(/\/admin\/login/);
    await expect(phone.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});
