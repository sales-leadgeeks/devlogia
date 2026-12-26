import { z } from "zod";

import { confirmPassword, confirmSecondFactor } from "@/lib/account/confirm";
import { mfaChangedEmail } from "@/lib/account/emails";
import { enableMfa, removeMfa, startMfaSetup } from "@/lib/account/mfa";
import { route } from "@/lib/api/handler";
import { recordAuditLog } from "@/lib/audit";
import { deliverEmailsSoon, queueEmail } from "@/lib/email";
import { prisma } from "@/lib/prisma";
import { codeSchema, confirmationLimit, currentPasswordSchema } from "@/lib/validations/account";

/** Step 1: returns the secret for the authenticator app. Nothing changes yet. */
export const POST = route(
  { access: "session", rateLimit: confirmationLimit, body: z.object({ password: currentPasswordSchema }) },
  async ({ user, body: { password } }) => {
    await confirmPassword(user.id, password);
    return startMfaSetup(user);
  },
);

/** Step 2: a first code proves that the app works. Returns the recovery codes, only this once. */
export const PUT = route(
  { access: "session", rateLimit: confirmationLimit, body: z.object({ code: codeSchema }) },
  async ({ user, body: { code } }) => {
    const recoveryCodes = await enableMfa(user.id, code);
    await recordAuditLog({ userId: user.id, action: "auth:mfa_enable", targetId: user.id });
    await queueEmail(prisma, { kind: "mfa-changed", to: user.email, message: mfaChangedEmail(true) });
    deliverEmailsSoon();
    return { recoveryCodes };
  },
);

export const DELETE = route(
  {
    access: "session",
    rateLimit: confirmationLimit,
    body: z.object({ password: currentPasswordSchema, code: codeSchema }),
  },
  async ({ user, body: { password, code } }) => {
    await confirmPassword(user.id, password);
    await confirmSecondFactor(user.id, code);
    await prisma.$transaction(async (tx) => {
      await removeMfa(tx, user.id);
      await tx.auditLog.create({ data: { userId: user.id, action: "auth:mfa_disable", targetId: user.id } });
      await queueEmail(tx, { kind: "mfa-changed", to: user.email, message: mfaChangedEmail(false) });
    });
    deliverEmailsSoon();
    return { success: true };
  },
);
