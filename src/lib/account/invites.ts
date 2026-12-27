import type { Prisma, RoleName } from "@prisma/client";

import { inviteEmail } from "@/lib/account/emails";
import { accountLabel, accountLabelSelect } from "@/lib/account/personal-data";
import { hashPassword } from "@/lib/account/password";
import { passwordProblem } from "@/lib/account/password-policy";
import { consumeAccountToken, createAccountToken } from "@/lib/account/tokens";
import { badRequest, conflict } from "@/lib/api/errors";
import { deliverEmailsSoon, queueEmail } from "@/lib/email";
import { prisma } from "@/lib/prisma";
import type { Role } from "@/lib/rbac";
import { fromRoleName, toRoleName } from "@/lib/roles";

/** Invites are the only way to a new account. */

const ROLE_NAMES: Record<Role, string> = {
  superadmin: "owner",
  tenantAdmin: "team administrator",
  admin: "administrator",
  editor: "editor",
  writer: "writer",
  viewer: "viewer",
};

export async function createInvite(actor: { readonly id: string; readonly email: string }, email: string, role: Role) {
  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) {
    throw conflict("There is already an account with this address");
  }
  const invite = await prisma.$transaction(async (tx) => {
    const created = await createAccountToken(tx, {
      type: "INVITE",
      email,
      role: toRoleName(role),
      invitedById: actor.id,
    });
    await queueEmail(tx, { kind: "invite", to: email, message: inviteEmail(created.url, actor.email, ROLE_NAMES[role]) });
    await tx.auditLog.create({
      data: { userId: actor.id, action: "user:invite", targetId: created.id, meta: { email, role } },
    });
    return created;
  });
  deliverEmailsSoon();
  return invite;
}

export async function listInvites() {
  const invites = await prisma.accountToken.findMany({
    where: { type: "INVITE", usedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: { id: true, email: true, role: true, createdAt: true, expiresAt: true, invitedBy: { select: accountLabelSelect } },
  });
  return invites.map(({ role, invitedBy, createdAt, expiresAt, ...invite }) => ({
    ...invite,
    role: fromRoleName(role ?? "VIEWER"),
    invitedBy: accountLabel(invitedBy),
    createdAt: createdAt.toISOString(),
    expiresAt: expiresAt.toISOString(),
  }));
}

export type PendingInvite = Awaited<ReturnType<typeof listInvites>>[number];

/** Creates the account an invite stands for. Following the link proves the address. */
export async function createInvitedUser(
  tx: Prisma.TransactionClient,
  invite: { readonly email: string; readonly role: RoleName | null },
  account: { readonly passwordHash: string; readonly name?: string | null },
) {
  const user = await tx.user.create({
    data: {
      email: invite.email,
      name: account.name || null,
      passwordHash: account.passwordHash,
      emailVerifiedAt: new Date(),
      roles: { create: { role: { connect: { name: invite.role ?? "VIEWER" } } } },
    },
    select: { id: true, email: true },
  });
  await tx.auditLog.create({ data: { userId: user.id, action: "user:create", targetId: user.id, meta: { via: "invite" } } });
  return user;
}

export async function acceptInvite(secret: string, account: { readonly password: string; readonly name?: string | null }) {
  const passwordHash = await hashPassword(account.password);
  try {
    return await prisma.$transaction(async (tx) => {
      const invite = await consumeAccountToken(tx, "INVITE", secret);
      const problem = passwordProblem(account.password, invite.email);
      if (problem) {
        throw badRequest(problem, { issues: [{ path: "password", message: problem }] });
      }
      return createInvitedUser(tx, invite, { passwordHash, name: account.name });
    });
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") {
      throw conflict("There is already an account with this address. Sign in instead.");
    }
    throw error;
  }
}
