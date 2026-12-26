import type { Prisma } from "@prisma/client";

import { badRequest, forbidden } from "@/lib/api/errors";
import { assignableRoles, resolveHighestRole, type Role } from "@/lib/rbac";
import { toRoleName } from "@/lib/roles";

export const adminUserSelect = {
  id: true,
  email: true,
  name: true,
  isActive: true,
  createdAt: true,
  mfaEnabledAt: true,
  roles: { select: { role: { select: { name: true } } } },
} satisfies Prisma.UserSelect;

export type AdminUserRecord = Prisma.UserGetPayload<{ select: typeof adminUserSelect }>;

export function roleOf(user: Pick<AdminUserRecord, "roles">): Role {
  return resolveHighestRole(user.roles.map((entry) => entry.role.name.toLowerCase()));
}

export function toAdminUser(user: AdminUserRecord) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    hasMfa: user.mfaEnabledAt !== null,
    isActive: user.isActive,
    createdAt: user.createdAt.toISOString(),
    role: roleOf(user),
  };
}

/** An actor may only touch accounts whose current role, and new role, they could assign themselves. */
export function assertCanAssign(actor: { role: Role }, ...roles: readonly Role[]) {
  const allowed = assignableRoles(actor.role);
  if (roles.some((role) => !allowed.includes(role))) {
    throw forbidden("You cannot manage accounts with that role");
  }
}

/** Keeps at least one account that can still administer the site. Call it inside the transaction. */
export async function assertNotLastSuperadmin(tx: Prisma.TransactionClient, userId: string) {
  const others = await tx.user.count({
    where: {
      id: { not: userId },
      isActive: true,
      roles: { some: { role: { name: toRoleName("superadmin") } } },
    },
  });
  if (others === 0) {
    throw badRequest("Cannot remove the last superadmin.");
  }
}
