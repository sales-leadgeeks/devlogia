import type { Prisma } from "@prisma/client";

import { accountLockedEmail } from "@/lib/account/emails";
import { verifySecondFactor } from "@/lib/account/mfa";
import { hashPassword, needsRehash, verifyPassword } from "@/lib/account/password";
import { recordAuditLog } from "@/lib/audit";
import { deliverEmailsSoon, queueEmail } from "@/lib/email";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, parseRateLimit } from "@/lib/ratelimit";

/**
 * Signing in with a password.
 *
 * Two limits work together. Each address gets a number of attempts per minutes, whatever account it
 * tries. Each account is locked for a while after several wrong attempts in a row, whatever address
 * they come from. A locked account answers exactly like a wrong password, and so does an address
 * that does not exist: nobody learns from the login page who has an account.
 */

/** Codes for the login form. The first is the only answer to every kind of wrong credentials. */
export type LoginFailure = "INVALID" | "TOO_MANY_ATTEMPTS" | "CODE_REQUIRED" | "CODE_INVALID";

export class LoginError extends Error {
  constructor(readonly failure: LoginFailure) {
    super(failure);
    this.name = "LoginError";
  }
}

/** Wrong attempts in a row before the first pause. Each further one doubles it. */
const FREE_ATTEMPTS = 5;
const FIRST_LOCK_MS = 60_000;
const MAX_LOCK_MS = 30 * 60_000;

export function lockDurationMs(failedLogins: number) {
  if (failedLogins < FREE_ATTEMPTS) {
    return 0;
  }
  return Math.min(FIRST_LOCK_MS * 2 ** (failedLogins - FREE_ATTEMPTS), MAX_LOCK_MS);
}

async function recordFailure(user: { readonly id: string; readonly email: string }) {
  const { failedLogins } = await prisma.user.update({
    where: { id: user.id },
    data: { failedLogins: { increment: 1 } },
    select: { failedLogins: true },
  });
  const duration = lockDurationMs(failedLogins);
  if (duration === 0) {
    return;
  }

  await prisma.user.update({ where: { id: user.id }, data: { lockedUntil: new Date(Date.now() + duration) } });
  await recordAuditLog({ action: "auth:lockout", targetId: user.id, meta: { failedLogins, minutes: duration / 60_000 } });
  // One email per series, not one per attempt.
  if (failedLogins === FREE_ATTEMPTS) {
    await queueEmail(prisma, { kind: "account-locked", to: user.email, message: accountLockedEmail() });
    deliverEmailsSoon();
  }
}

const loginSelect = {
  id: true,
  email: true,
  passwordHash: true,
  isActive: true,
  lockedUntil: true,
  failedLogins: true,
  mfaSecret: true,
  mfaEnabledAt: true,
  mfaLastStep: true,
} satisfies Prisma.UserSelect;

export async function authenticate(input: {
  readonly email: string;
  readonly password: string;
  readonly code?: string;
  readonly ipAddress: string | null;
}) {
  const limit = parseRateLimit(process.env.LOGIN_RATE_LIMIT, 20);
  const throttle = await checkRateLimit(`login:${input.ipAddress ?? "unknown"}`, limit, 5 * 60_000);
  if (!throttle.success) {
    throw new LoginError("TOO_MANY_ATTEMPTS");
  }

  const user = await prisma.user.findUnique({ where: { email: input.email }, select: loginSelect });
  // Checked in every case, so that the answer takes equally long.
  const isPasswordRight = await verifyPassword(input.password, user?.passwordHash);
  const isLocked = Boolean(user?.lockedUntil && user.lockedUntil > new Date());
  if (!user || !user.isActive || isLocked) {
    throw new LoginError("INVALID");
  }
  if (!isPasswordRight) {
    await recordFailure(user);
    throw new LoginError("INVALID");
  }

  if (user.mfaEnabledAt) {
    if (!input.code?.trim()) {
      throw new LoginError("CODE_REQUIRED");
    }
    if (!(await verifySecondFactor(user, input.code))) {
      await recordFailure(user);
      throw new LoginError("CODE_INVALID");
    }
  }

  if (user.failedLogins > 0 || user.lockedUntil || needsRehash(user.passwordHash)) {
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLogins: 0,
        lockedUntil: null,
        ...(needsRehash(user.passwordHash) ? { passwordHash: await hashPassword(input.password) } : {}),
      },
    });
  }
  return { id: user.id, email: user.email };
}
