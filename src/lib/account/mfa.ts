import { randomInt } from "node:crypto";

import type { Prisma } from "@prisma/client";

import { hashToken } from "@/lib/account/tokens";
import { createTotpSecret, matchTotp, totpUri } from "@/lib/account/totp";
import { badRequest, conflict } from "@/lib/api/errors";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { decrypt, encrypt } from "@/lib/security/encryption";
import { siteConfig } from "@/lib/seo";

type Tx = Prisma.TransactionClient;

const RECOVERY_CODE_COUNT = 10;
/** Without characters that are easy to mix up on paper. */
const RECOVERY_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

const normalizeCode = (code: string) => code.toLowerCase().replace(/[^a-z0-9]/g, "");

function createRecoveryCode() {
  const chars = Array.from({ length: 12 }, () => RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)]).join("");
  return chars.replace(/(.{4})(?=.)/g, "$1-");
}

/** Replaces all recovery codes. They are shown once; only hashes are stored. */
async function replaceRecoveryCodes(tx: Tx, userId: string) {
  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, createRecoveryCode);
  await tx.recoveryCode.deleteMany({ where: { userId } });
  await tx.recoveryCode.createMany({
    data: codes.map((code) => ({ userId, codeHash: hashToken(normalizeCode(code)) })),
  });
  return codes;
}

function readSecret(encrypted: string | null) {
  if (!encrypted) {
    return null;
  }
  try {
    return decrypt("mfa", encrypted);
  } catch (error) {
    // The key was lost. Recovery codes still work, and an administrator can reset the second factor.
    logger.error({ err: error }, "A two-factor secret cannot be decrypted with the configured keys");
    return null;
  }
}

type MfaState = { readonly id: string; readonly mfaSecret: string | null; readonly mfaLastStep: number | null };

/** Accepts a code from the app or a recovery code. Each works once, also for simultaneous requests. */
export async function verifySecondFactor(user: MfaState, code: string) {
  const secret = readSecret(user.mfaSecret);
  const step = secret ? matchTotp(secret, code, user.mfaLastStep) : null;
  if (step !== null) {
    const { count } = await prisma.user.updateMany({
      where: { id: user.id, OR: [{ mfaLastStep: null }, { mfaLastStep: { lt: step } }] },
      data: { mfaLastStep: step },
    });
    return count === 1;
  }

  const { count } = await prisma.recoveryCode.updateMany({
    where: { userId: user.id, codeHash: hashToken(normalizeCode(code)), usedAt: null },
    data: { usedAt: new Date() },
  });
  return count === 1;
}

/** Creates a secret that does nothing until `enableMfa` proves that the app has it. */
export async function startMfaSetup(user: { readonly id: string; readonly email: string }) {
  const secret = createTotpSecret();
  const { count } = await prisma.user.updateMany({
    where: { id: user.id, mfaEnabledAt: null },
    data: { mfaSecret: encrypt("mfa", secret), mfaLastStep: null },
  });
  if (count === 0) {
    throw conflict("Two-factor authentication is already on");
  }
  return { secret, uri: totpUri(secret, user.email, siteConfig.name) };
}

export async function enableMfa(userId: string, code: string) {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { mfaSecret: true, mfaEnabledAt: true },
  });
  if (user.mfaEnabledAt) {
    throw conflict("Two-factor authentication is already on");
  }
  const secret = readSecret(user.mfaSecret);
  const step = secret ? matchTotp(secret, code, null) : null;
  if (step === null) {
    throw badRequest("The code is not right. Check that the clock of your phone is set automatically.");
  }
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.user.updateMany({
      where: { id: userId, mfaEnabledAt: null, mfaSecret: user.mfaSecret },
      data: { mfaEnabledAt: new Date(), mfaLastStep: step },
    });
    if (count === 0) {
      throw conflict("The setup changed in the meantime. Start again.");
    }
    return replaceRecoveryCodes(tx, userId);
  });
}

export const renewRecoveryCodes = (userId: string) => prisma.$transaction((tx) => replaceRecoveryCodes(tx, userId));

export async function removeMfa(tx: Tx, userId: string) {
  await tx.user.update({ where: { id: userId }, data: { mfaSecret: null, mfaEnabledAt: null, mfaLastStep: null } });
  await tx.recoveryCode.deleteMany({ where: { userId } });
}

export const countRecoveryCodes = (userId: string) => prisma.recoveryCode.count({ where: { userId, usedAt: null } });
