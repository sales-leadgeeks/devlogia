import { revalidateTag } from "next/cache";
import { z } from "zod";

import { eraseAccount } from "@/lib/account/personal-data";
import { signOutEverywhere } from "@/lib/account/sessions";
import { badRequest, notFound } from "@/lib/api/errors";
import { authorizeGlobal, route } from "@/lib/api/handler";
import { recordAuditLog } from "@/lib/audit";
import { CONTENT_TAG } from "@/lib/cms/cache-tag";
import { prisma } from "@/lib/prisma";
import { toRoleName } from "@/lib/roles";
import { adminUserSelect, assertCanAssign, assertNotLastSuperadmin, roleOf, toAdminUser } from "@/lib/users/admin";
import { idParams } from "@/lib/validations/common";

const updateSchema = z
  .object({
    role: z.enum(["superadmin", "tenantAdmin", "admin", "editor", "writer", "viewer"]).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((body) => body.role !== undefined || body.isActive !== undefined, "Send a role or isActive to change");

export const PATCH = route(
  { access: "user:update", params: idParams, body: updateSchema },
  async ({ user: actor, params: { id }, body }) => {
    if (body.isActive !== undefined) {
      authorizeGlobal(actor, body.isActive ? "user:activate" : "user:deactivate");
    }

    // Serializable, so two concurrent demotions cannot both see "another superadmin remains".
    const { before, after } = await prisma.$transaction(
      async (tx) => {
        const target = await tx.user.findUnique({ where: { id, deletedAt: null }, select: adminUserSelect });
        if (!target) {
          throw notFound();
        }

        const currentRole = roleOf(target);
        const nextRole = body.role ?? currentRole;
        const nextActive = body.isActive ?? target.isActive;
        assertCanAssign(actor, currentRole, nextRole);

        if (nextRole === currentRole && nextActive === target.isActive) {
          return { before: target, after: target };
        }
        if (id === actor.id) {
          throw badRequest("You cannot change your own role or deactivate your own account.");
        }
        if (currentRole === "superadmin" && target.isActive && (nextRole !== "superadmin" || !nextActive)) {
          await assertNotLastSuperadmin(tx, id);
        }

        const updated = await tx.user.update({
          where: { id },
          data: {
            isActive: nextActive,
            ...(nextRole === currentRole
              ? {}
              : { roles: { deleteMany: {}, create: { role: { connect: { name: toRoleName(nextRole) } } } } }),
          },
          select: adminUserSelect,
        });
        if (target.isActive && !nextActive) {
          // Otherwise the old sessions would come back to life with the next activation.
          await signOutEverywhere(tx, id);
        }
        return { before: target, after: updated };
      },
      { isolationLevel: "Serializable" },
    );

    if (roleOf(before) !== roleOf(after)) {
      await recordAuditLog({
        userId: actor.id,
        action: "user:role_change",
        targetId: id,
        meta: { from: roleOf(before), to: roleOf(after) },
      });
    }
    if (before.isActive !== after.isActive) {
      await recordAuditLog({
        userId: actor.id,
        action: after.isActive ? "user:activate" : "user:deactivate",
        targetId: id,
      });
    }

    return { user: toAdminUser(after) };
  },
);

export const DELETE = route({ access: "user:delete", params: idParams }, async ({ user: actor, params: { id } }) => {
  if (actor.id === id) {
    throw badRequest("You cannot delete your own account.");
  }

  await prisma.$transaction(
    async (tx) => {
      const existing = await tx.user.findUnique({ where: { id, deletedAt: null }, select: adminUserSelect });
      if (!existing) {
        throw notFound();
      }

      const role = roleOf(existing);
      assertCanAssign(actor, role);
      if (role === "superadmin") {
        await assertNotLastSuperadmin(tx, id);
      }

      await eraseAccount(tx, id);
    },
    { isolationLevel: "Serializable" },
  );

  await recordAuditLog({
    userId: actor.id,
    action: "user:delete",
    targetId: id,
  });
  // Articles no longer show the name.
  revalidateTag(CONTENT_TAG, { expire: 0 });

  return { success: true };
});
