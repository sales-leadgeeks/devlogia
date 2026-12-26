import { createHash, randomBytes } from "node:crypto";

import type { AccountTokenType, Prisma, RoleName } from "@prisma/client";

import { badRequest } from "@/lib/api/errors";
import { siteConfig } from "@/lib/seo";

type Tx = Prisma.TransactionClient;

const LIFETIME_MS: Record<AccountTokenType, number> = {
  INVITE: 7 * 24 * 60 * 60_000,
  PASSWORD_RESET: 30 * 60_000,
  EMAIL_VERIFICATION: 24 * 60 * 60_000,
};

const PAGES: Record<AccountTokenType, string> = {
  INVITE: "/admin/accept-invite",
  PASSWORD_RESET: "/admin/reset-password",
  EMAIL_VERIFICATION: "/admin/verify-email",
};

/** The secret is random and long, so a fast hash is enough. */
export const hashToken = (secret: string) => createHash("sha256").update(secret).digest("hex");

/** Creates a link and makes earlier ones for the same purpose useless. The secret is only in the result. */
export async function createAccountToken(
  tx: Tx,
  token: {
    readonly type: AccountTokenType;
    readonly email: string;
    readonly userId?: string;
    readonly role?: RoleName;
    readonly invitedById?: string;
  },
) {
  const { type, email, userId } = token;
  await tx.accountToken.updateMany({
    where: { type, usedAt: null, ...(userId ? { userId } : { email }) },
    data: { usedAt: new Date() },
  });
  const secret = randomBytes(32).toString("base64url");
  const row = await tx.accountToken.create({
    data: { ...token, tokenHash: hashToken(secret), expiresAt: new Date(Date.now() + LIFETIME_MS[type]) },
  });
  return { id: row.id, expiresAt: row.expiresAt, url: `${siteConfig.url}${PAGES[type]}?token=${secret}` };
}

const valid = (type: AccountTokenType, secret: string) => ({
  type,
  tokenHash: hashToken(secret),
  usedAt: null,
  expiresAt: { gt: new Date() },
});

/** Looks at a link without using it up, for the page behind it. */
export function peekAccountToken(db: Pick<Tx, "accountToken">, type: AccountTokenType, secret: string) {
  return db.accountToken.findFirst({ where: valid(type, secret) });
}

/** Uses up a link. Of two simultaneous requests only one gets through. */
export async function consumeAccountToken(tx: Tx, type: AccountTokenType, secret: string) {
  const token = await peekAccountToken(tx, type, secret);
  const { count } = token
    ? await tx.accountToken.updateMany({ where: { id: token.id, usedAt: null }, data: { usedAt: new Date() } })
    : { count: 0 };
  if (!token || count === 0) {
    throw badRequest("This link has expired or was used already. Ask for a new one.");
  }
  return token;
}
