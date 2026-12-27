// @vitest-environment node
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { expect, it } from "vitest";

import { authenticate } from "@/lib/account/login";
import { prisma } from "@/lib/prisma";

const run = (email: string, password: string) =>
  promisify(execFile)("node_modules/.bin/tsx", ["prisma/seed-production.ts"], {
    env: { ...process.env, SEED_SUPERADMIN_EMAIL: email, SEED_SUPERADMIN_PASSWORD: password },
  });
const signIn = (email: string, password: string) =>
  authenticate({ email, password, ipAddress: "192.0.2.77" });

it("creates the first owner, also with a database on the same machine, and lets them back in later", async () => {
  const email = `owner-${Date.now()}@example.com`;
  expect((await run(email, "a first long password")).stdout).toContain("is an owner now");
  await expect(signIn(email, "a first long password")).resolves.toMatchObject({ email });

  await prisma.user.update({
    where: { email },
    data: { failedLogins: 9, lockedUntil: new Date(Date.now() + 60_000), mfaSecret: "lost", mfaEnabledAt: new Date(), isActive: false },
  });
  await expect(signIn(email, "a first long password")).rejects.toThrow();
  expect((await run(email, "another long password")).stdout).toContain("has the new password");
  await expect(signIn(email, "another long password")).resolves.toMatchObject({ email });
  await expect(signIn(email, "a first long password")).rejects.toThrow();
}, 30_000);

it("refuses addresses and passwords that are only for tests", async () => {
  await expect(run("owner@devlogia.test", "a first long password")).rejects.toMatchObject({ stderr: expect.stringContaining("real address") });
  await expect(run("owner@example.com", "owner123")).rejects.toMatchObject({ stderr: expect.stringContaining("16 characters") });
});
