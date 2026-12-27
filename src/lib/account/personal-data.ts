import type { Prisma } from "@prisma/client";

import { UNUSABLE_PASSWORD } from "@/lib/account/password";
import { DELETED_DOMAIN } from "@/lib/email";
import { toStream, writeTables, type Tables } from "@/lib/export/tables";
import { prisma } from "@/lib/prisma";
import { siteConfig } from "@/lib/seo";

/**
 * Everything this site knows about one account. `email` is null when nobody has confirmed the address:
 * comments and subscriptions are linked by address only, and could be somebody else's.
 */
const tablesOf = (userId: string, email: string | null): Tables => {
  const when = { createdAt: true } as const;
  const own = <T>(rows: Promise<T[]>) => (email ? rows : Promise.resolve([]));
  return {
    posts: (page) =>
      prisma.post.findMany({ ...page, where: { authorId: userId }, include: { tags: { select: { tag: { select: { name: true } } } }, translations: true } }),
    translationsForOthers: (page) => prisma.postTranslation.findMany({ ...page, where: { editorId: userId, post: { authorId: { not: userId } } } }),
    pages: (page) => prisma.page.findMany({ ...page, where: { authorId: userId } }),
    media: (page) => prisma.media.findMany({ ...page, where: { ownerId: userId }, omit: { blurDataUrl: true } }),
    comments: (page) => own(prisma.comment.findMany({ ...page, where: { authorEmail: email ?? "" }, omit: { flags: true } })),
    newsletter: (page) => own(prisma.subscriber.findMany({ ...page, where: { email: email ?? "" } })),
    savedArticles: (page) =>
      prisma.bookmark.findMany({ ...page, where: { userId }, select: { id: true, ...when, post: { select: { title: true, slug: true } } } }),
    signInMethods: (page) => prisma.oAuthAccount.findMany({ ...page, where: { userId }, select: { id: true, provider: true, ...when } }),
    devices: (page) =>
      prisma.userSession.findMany({ ...page, where: { userId }, select: { id: true, userAgent: true, ipAddress: true, ...when, lastSeenAt: true } }),
    apiKeys: (page) =>
      prisma.apiKey.findMany({ ...page, where: { createdById: userId }, select: { id: true, name: true, scopes: true, status: true, ...when, lastUsedAt: true } }),
    emails: (page) => prisma.emailMessage.findMany({ ...page, where: { recipient: email ?? "" }, select: { id: true, kind: true, ...when, sentAt: true } }),
    aiUsage: (page) =>
      prisma.aIUsage.findMany({ ...page, where: { userId }, select: { id: true, task: true, model: true, tokensIn: true, tokensOut: true, ...when } }),
    aiRequests: (page) => prisma.aIAuditLog.findMany({ ...page, where: { userId }, select: { id: true, task: true, promptExcerpt: true, ...when } }),
    workspaces: (page) =>
      prisma.workspaceMember.findMany({ ...page, where: { userId }, select: { id: true, role: true, workspace: { select: { name: true } } } }),
    pluginSubmissions: (page) => prisma.pluginSubmission.findMany({ ...page, where: { ownerId: userId } }),
    activity: (page) => prisma.auditLog.findMany({ ...page, where: { userId }, select: { id: true, action: true, targetId: true, meta: true, ...when } }),
  };
};

export async function exportAccount(userId: string): Promise<ReadableStream<Uint8Array>> {
  const account = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      name: true,
      slug: true,
      bio: true,
      avatarUrl: true,
      websiteUrl: true,
      createdAt: true,
      emailVerifiedAt: true,
      mfaEnabledAt: true,
      roles: { select: { assignedAt: true, role: { select: { name: true } } } },
    },
  });
  const head = { site: siteConfig.url, exportedAt: new Date().toISOString(), account };
  return toStream(writeTables(head, tablesOf(userId, account.emailVerifiedAt ? account.email : null)));
}

/** The names of deleted accounts are gone. This is what stands in their place in the console. */
export const DELETED_ACCOUNT = "Deleted account";

type AccountRow = { readonly email: string; readonly deletedAt: Date | null };
export const accountLabelSelect = { email: true, deletedAt: true } as const;
/** How the console names an account. Null when there never was one. */
export const accountLabel = (account: AccountRow | null | undefined) => (account ? (account.deletedAt ? DELETED_ACCOUNT : account.email) : null);

/**
 * Removes a person from the site and keeps their work. The row stays as an empty shell, because
 * articles, their history and the audit log point to it, but nothing in it leads back to somebody.
 *
 * Deleted: name, address, profile, password, devices, sign-in methods, saved articles, the texts sent
 * to AI, and emails. Comments stay without name and address, so that the answers still make sense.
 * The newsletter ends, and API keys stop working.
 */
export async function eraseAccount(tx: Prisma.TransactionClient, userId: string, now = new Date()) {
  const { email, emailVerifiedAt } = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true, emailVerifiedAt: true } });

  await tx.user.update({
    where: { id: userId },
    data: {
      email: `${userId}@${DELETED_DOMAIN}`,
      emailVerifiedAt: null,
      name: null,
      slug: null,
      bio: null,
      avatarUrl: null,
      websiteUrl: null,
      passwordHash: UNUSABLE_PASSWORD,
      mfaSecret: null,
      mfaEnabledAt: null,
      mfaLastStep: null,
      failedLogins: 0,
      lockedUntil: null,
      aiMonthlyTokens: null,
      isActive: false,
      tokenVersion: { increment: 1 },
      deletedAt: now,
    },
  });
  const own = { where: { userId } };
  await tx.userSession.deleteMany(own);
  await tx.recoveryCode.deleteMany(own);
  await tx.oAuthAccount.deleteMany(own);
  await tx.userRole.deleteMany(own);
  await tx.bookmark.deleteMany(own);
  await tx.userProfile.deleteMany(own);
  await tx.presenceState.deleteMany(own);
  await tx.workspaceMember.deleteMany(own);
  await tx.aIAuditLog.deleteMany(own);
  await tx.accountToken.deleteMany({ where: { OR: [{ userId }, { email }] } });
  await tx.apiKey.updateMany({ where: { createdById: userId, status: "ACTIVE" }, data: { status: "REVOKED", revokedAt: now } });
  await tx.emailMessage.deleteMany({ where: { recipient: email } });

  // Invitations and earlier deletions noted the address.
  const notes = await tx.auditLog.findMany({ where: { action: { startsWith: "user:" }, meta: { path: "$.email", equals: email } }, select: { id: true, meta: true } });
  for (const { id, meta } of notes) {
    const rest = { ...(meta as Prisma.JsonObject) };
    delete rest.email;
    await tx.auditLog.update({ where: { id }, data: { meta: rest } });
  }

  if (emailVerifiedAt) {
    await tx.comment.updateMany({ where: { authorEmail: email }, data: { authorName: "", authorEmail: "", notifyReplies: false } });
    // The cleanup job removes the row once an external newsletter service has heard about it.
    await tx.subscriber.updateMany({
      where: { email, status: { not: "UNSUBSCRIBED" } },
      data: { status: "UNSUBSCRIBED", unsubscribedAt: now, syncedAt: null },
    });
  }
}
