import { verifySecondFactor } from "@/lib/account/mfa";
import { UNUSABLE_PASSWORD, verifyPassword } from "@/lib/account/password";
import { badRequest } from "@/lib/api/errors";
import { prisma } from "@/lib/prisma";

const refuse = (path: string, message: string) => badRequest(message, { issues: [{ path, message }] });

/**
 * Asks for the password again before a change that would let somebody with an unlocked laptop keep
 * the account. Routes that use it need a rate limit per user.
 */
export async function confirmPassword(userId: string, password: string) {
  const { passwordHash } = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { passwordHash: true } });
  if (passwordHash === UNUSABLE_PASSWORD) {
    throw refuse("password", "This account has no password yet. Set one with “Forgot password” on the login page.");
  }
  if (!(await verifyPassword(password, passwordHash))) {
    throw refuse("password", "The password is not right");
  }
}

export async function confirmSecondFactor(userId: string, code: string) {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { id: true, mfaSecret: true, mfaLastStep: true, mfaEnabledAt: true },
  });
  if (!user.mfaEnabledAt) {
    throw badRequest("Two-factor authentication is off");
  }
  if (!(await verifySecondFactor(user, code))) {
    throw refuse("code", "The code is not right or was used already. Wait for the next one.");
  }
}
