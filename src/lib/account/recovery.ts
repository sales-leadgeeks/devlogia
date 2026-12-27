import type { Prisma } from "@prisma/client";

import { emailChangedEmail, passwordChangedEmail, passwordResetEmail, verifyEmailEmail } from "@/lib/account/emails";
import { hashPassword } from "@/lib/account/password";
import { passwordProblem } from "@/lib/account/password-policy";
import { endSessions, signOutEverywhere } from "@/lib/account/sessions";
import { consumeAccountToken, createAccountToken } from "@/lib/account/tokens";
import { badRequest, conflict } from "@/lib/api/errors";
import { deliverEmailsSoon, queueEmail } from "@/lib/email";
import { prisma } from "@/lib/prisma";

type Tx = Prisma.TransactionClient;

function assertGoodPassword(password: string, email: string) {
  const problem = passwordProblem(password, email);
  if (problem) {
    throw badRequest(problem, { issues: [{ path: "password", message: problem }] });
  }
}

const audit = (tx: Tx, action: string, userId: string, actorId: string | null = userId) =>
  tx.auditLog.create({ data: { userId: actorId, action, targetId: userId } });

/** Sends a reset link if the account exists. The caller answers the same either way. */
export async function requestPasswordReset(email: string) {
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, email: true, isActive: true } });
  if (!user?.isActive) {
    return;
  }
  await prisma.$transaction(async (tx) => {
    const { url } = await createAccountToken(tx, { type: "PASSWORD_RESET", email: user.email, userId: user.id });
    await queueEmail(tx, { kind: "password-reset", to: user.email, message: passwordResetEmail(url) });
    await audit(tx, "auth:reset_request", user.id, null);
  });
  deliverEmailsSoon();
}

/** For sites without email: an administrator passes the link on. */
export function createResetLink(user: { readonly id: string; readonly email: string }, actorId: string) {
  return prisma.$transaction(async (tx) => {
    const link = await createAccountToken(tx, { type: "PASSWORD_RESET", email: user.email, userId: user.id });
    await audit(tx, "auth:reset_link", user.id, actorId);
    return link;
  });
}

/** Sets a new password with a link. Ends every session, because the old password may be known. */
export async function resetPassword(secret: string, password: string) {
  const passwordHash = await hashPassword(password);
  await prisma.$transaction(async (tx) => {
    const token = await consumeAccountToken(tx, "PASSWORD_RESET", secret);
    const user = token.userId ? await tx.user.findUnique({ where: { id: token.userId } }) : null;
    if (!user?.isActive) {
      throw badRequest("This account cannot be used any more. Ask an administrator.");
    }
    assertGoodPassword(password, user.email);
    await tx.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        failedLogins: 0,
        lockedUntil: null,
        // The link arrived there, which proves the address, unless it was changed since.
        ...(token.email === user.email && !user.emailVerifiedAt ? { emailVerifiedAt: new Date() } : {}),
      },
    });
    await signOutEverywhere(tx, user.id);
    await audit(tx, "auth:password_reset", user.id);
    await queueEmail(tx, { kind: "password-changed", to: user.email, message: passwordChangedEmail() });
  });
  deliverEmailsSoon();
}

/** Changes the password of somebody who is signed in, and signs out their other devices. */
export async function changePassword(
  user: { readonly id: string; readonly email: string; readonly sessionId?: string },
  password: string,
) {
  assertGoodPassword(password, user.email);
  const passwordHash = await hashPassword(password);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { passwordHash } });
    await endSessions(tx, user.id, { except: user.sessionId });
    // A link that was requested before must not undo the change.
    await tx.accountToken.updateMany({
      where: { userId: user.id, type: "PASSWORD_RESET", usedAt: null },
      data: { usedAt: new Date() },
    });
    await audit(tx, "auth:password_change", user.id);
    await queueEmail(tx, { kind: "password-changed", to: user.email, message: passwordChangedEmail() });
  });
  deliverEmailsSoon();
}

/** Sends a link to an address. The account starts to use it when the link is opened. */
export async function requestEmailVerification(userId: string, email: string) {
  await prisma.$transaction(async (tx) => {
    const { url } = await createAccountToken(tx, { type: "EMAIL_VERIFICATION", email, userId });
    await queueEmail(tx, { kind: "verify-email", to: email, message: verifyEmailEmail(url) });
  });
  deliverEmailsSoon();
}

export async function confirmEmail(secret: string) {
  try {
    const email = await prisma.$transaction(async (tx) => {
      const token = await consumeAccountToken(tx, "EMAIL_VERIFICATION", secret);
      const user = token.userId ? await tx.user.findUnique({ where: { id: token.userId } }) : null;
      if (!user?.isActive) {
        throw badRequest("This account cannot be used any more. Ask an administrator.");
      }
      await tx.user.update({ where: { id: user.id }, data: { email: token.email, emailVerifiedAt: new Date() } });
      if (user.email !== token.email) {
        // Reset links to the old address would otherwise still open the account.
        await tx.accountToken.updateMany({
          where: { userId: user.id, usedAt: null },
          data: { usedAt: new Date() },
        });
        await queueEmail(tx, { kind: "email-changed", to: user.email, message: emailChangedEmail(token.email) });
        await tx.auditLog.create({ data: { userId: user.id, action: "auth:email_change", targetId: user.id } });
      }
      return token.email;
    });
    deliverEmailsSoon();
    return email;
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") {
      throw conflict("This address belongs to another account by now");
    }
    throw error;
  }
}
