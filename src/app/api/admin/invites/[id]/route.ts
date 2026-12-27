import { notFound } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { prisma } from "@/lib/prisma";
import { fromRoleName } from "@/lib/roles";
import { assertCanAssign } from "@/lib/users/admin";
import { idParams } from "@/lib/validations/common";

/** Makes a pending invite useless. */
export const DELETE = route({ access: "user:invite", params: idParams }, async ({ user, params: { id } }) => {
  await prisma.$transaction(async (tx) => {
    const invite = await tx.accountToken.findFirst({ where: { id, type: "INVITE", usedAt: null } });
    if (!invite) {
      throw notFound("This invite was accepted or withdrawn already");
    }
    assertCanAssign(user, fromRoleName(invite.role ?? "VIEWER"));
    await tx.accountToken.update({ where: { id }, data: { usedAt: new Date() } });
    await tx.auditLog.create({
      data: { userId: user.id, action: "user:invite_withdraw", targetId: id, meta: { email: invite.email } },
    });
  });
  return { success: true };
});
