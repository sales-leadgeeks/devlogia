import { z } from "zod";

import { mfaChangedEmail } from "@/lib/account/emails";
import { removeMfa } from "@/lib/account/mfa";
import { createResetLink } from "@/lib/account/recovery";
import { signOutEverywhere } from "@/lib/account/sessions";
import { badRequest, notFound } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { deliverEmailsSoon, queueEmail } from "@/lib/email";
import { prisma } from "@/lib/prisma";
import { adminUserSelect, assertCanAssign, roleOf } from "@/lib/users/admin";
import { idParams } from "@/lib/validations/common";

/** Help for people who lost access: a reset link, a lost phone, a lost laptop. */
export const POST = route(
  {
    access: "user:update",
    params: idParams,
    body: z.object({ action: z.enum(["reset_link", "reset_mfa", "sign_out"]) }),
  },
  async ({ user: actor, params: { id }, body: { action } }) => {
    const target = await prisma.user.findUnique({ where: { id, deletedAt: null }, select: adminUserSelect });
    if (!target) {
      throw notFound();
    }
    // Whoever can reset the account of an administrator can become one.
    assertCanAssign(actor, roleOf(target));
    if (id === actor.id) {
      throw badRequest("Use your own security page for this");
    }

    switch (action) {
      case "reset_link": {
        const { url, expiresAt } = await createResetLink(target, actor.id);
        return { url, expiresAt };
      }
      case "reset_mfa":
        await prisma.$transaction(async (tx) => {
          await removeMfa(tx, id);
          await tx.auditLog.create({ data: { userId: actor.id, action: "auth:mfa_reset", targetId: id } });
          await queueEmail(tx, { kind: "mfa-changed", to: target.email, message: mfaChangedEmail(false) });
        });
        deliverEmailsSoon();
        return { success: true };
      case "sign_out":
        await prisma.$transaction(async (tx) => {
          await signOutEverywhere(tx, id);
          await tx.auditLog.create({ data: { userId: actor.id, action: "auth:sign_out_everywhere", targetId: id } });
        });
        return { success: true };
    }
  },
);
