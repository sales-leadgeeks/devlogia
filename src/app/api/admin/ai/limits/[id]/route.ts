import { z } from "zod";

import { canChangeLimit } from "@/lib/ai/budget";
import { forbidden, notFound } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { prisma } from "@/lib/prisma";
import { adminUserSelect, roleOf } from "@/lib/users/admin";
import { idParams } from "@/lib/validations/common";

/** Sets how many tokens one person may use per month. Null goes back to the limit in the settings. */
export const PUT = route(
  { access: "ai:manage", params: idParams, body: z.object({ monthlyTokens: z.number().int().min(0).max(1_000_000_000).nullable() }) },
  async ({ user: actor, params: { id }, body: { monthlyTokens } }) => {
    const target = await prisma.user.findUnique({ where: { id, deletedAt: null }, select: adminUserSelect });
    if (!target) {
      throw notFound();
    }
    if (!canChangeLimit(actor, { id, role: roleOf(target) })) {
      throw forbidden("Only an owner can change this limit.");
    }
    await prisma.$transaction([
      prisma.user.update({ where: { id }, data: { aiMonthlyTokens: monthlyTokens } }),
      prisma.auditLog.create({ data: { userId: actor.id, action: "ai:limit", targetId: id, meta: { monthlyTokens } } }),
    ]);
    return { monthlyTokens };
  },
);
