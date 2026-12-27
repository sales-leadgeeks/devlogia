import type { Account, Profile } from "next-auth";
import GitHubProvider from "next-auth/providers/github";
import GoogleProvider from "next-auth/providers/google";
import type { Provider } from "next-auth/providers/index";

import { createInvitedUser } from "@/lib/account/invites";
import { UNUSABLE_PASSWORD } from "@/lib/account/password";
import { recordAuditLog } from "@/lib/audit";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

/**
 * Signing in with GitHub or Google. Each is on when its two variables are set. It opens existing
 * accounts and accepts invites, but never creates an account by itself.
 */

type ProviderInfo = { readonly id: "github" | "google"; readonly name: string };

export function oauthProviders(): ProviderInfo[] {
  const { GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } = process.env;
  return [
    ...(GITHUB_CLIENT_ID && GITHUB_CLIENT_SECRET ? [{ id: "github", name: "GitHub" } as const] : []),
    ...(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET ? [{ id: "google", name: "Google" } as const] : []),
  ];
}

export function nextAuthOAuthProviders(): Provider[] {
  return oauthProviders().map(({ id }) =>
    id === "github"
      ? GitHubProvider({ clientId: process.env.GITHUB_CLIENT_ID!, clientSecret: process.env.GITHUB_CLIENT_SECRET! })
      : GoogleProvider({ clientId: process.env.GOOGLE_CLIENT_ID!, clientSecret: process.env.GOOGLE_CLIENT_SECRET! }),
  );
}

type GitHubEmail = { email: string; primary: boolean; verified: boolean };

/** An address counts only when the provider has verified it. Otherwise anybody could claim any account. */
async function verifiedEmail(account: Account, profile: Profile | undefined): Promise<string | null> {
  if (account.provider === "google") {
    const google = profile as { email?: string; email_verified?: boolean } | undefined;
    return google?.email_verified === true && google.email ? google.email.toLowerCase() : null;
  }
  if (account.provider === "github") {
    try {
      const response = await fetch("https://api.github.com/user/emails", {
        headers: { Authorization: `Bearer ${account.access_token}`, Accept: "application/vnd.github+json" },
        signal: AbortSignal.timeout(10_000),
      });
      const emails = response.ok ? ((await response.json()) as GitHubEmail[]) : [];
      return emails.find((entry) => entry.primary && entry.verified)?.email.toLowerCase() ?? null;
    } catch (error) {
      logger.warn({ err: error }, "GitHub did not return the email addresses of an account");
      return null;
    }
  }
  return null;
}

export type OAuthFailure = "OAuthNoAccount" | "OAuthEmailUnverified" | "OAuthNeedsPassword";
type OAuthResult = { readonly userId: string } | { readonly failure: OAuthFailure };

export async function signInWithOAuth(account: Account, profile: Profile | undefined): Promise<OAuthResult> {
  const { provider, providerAccountId } = account;
  const select = { id: true, isActive: true, mfaEnabledAt: true };
  const linked = await prisma.oAuthAccount.findUnique({
    where: { provider_providerAccountId: { provider, providerAccountId } },
    select: { user: { select } },
  });

  let user = linked?.user ?? null;
  if (!user) {
    const email = await verifiedEmail(account, profile);
    if (!email) {
      return { failure: "OAuthEmailUnverified" };
    }
    user = await prisma.user.findUnique({ where: { email }, select });
    if (!user) {
      return acceptInviteWithOAuth(provider, providerAccountId, email);
    }
  }

  if (!user.isActive) {
    return { failure: "OAuthNoAccount" };
  }
  // The provider knows nothing about our second factor, so it must not become a way around it.
  if (user.mfaEnabledAt) {
    return { failure: "OAuthNeedsPassword" };
  }
  if (!linked) {
    await prisma.oAuthAccount.create({ data: { provider, providerAccountId, userId: user.id } });
    await recordAuditLog({ userId: user.id, action: "auth:oauth_link", targetId: user.id, meta: { provider } });
  }
  return { userId: user.id };
}

async function acceptInviteWithOAuth(provider: string, providerAccountId: string, email: string): Promise<OAuthResult> {
  return prisma.$transaction(async (tx) => {
    const invite = await tx.accountToken.findFirst({
      where: { type: "INVITE", email, usedAt: null, expiresAt: { gt: new Date() } },
    });
    const claimed = invite
      ? await tx.accountToken.updateMany({ where: { id: invite.id, usedAt: null }, data: { usedAt: new Date() } })
      : { count: 0 };
    if (!invite || claimed.count === 0) {
      return { failure: "OAuthNoAccount" } as const;
    }
    const user = await createInvitedUser(tx, invite, { passwordHash: UNUSABLE_PASSWORD });
    await tx.oAuthAccount.create({ data: { provider, providerAccountId, userId: user.id } });
    return { userId: user.id };
  });
}
