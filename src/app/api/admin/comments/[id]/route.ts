import { z } from "zod";

import { notFound } from "@/lib/api/errors";
import { authorize, route } from "@/lib/api/handler";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { idParams } from "@/lib/validations/common";

const updateSchema = z.object({ status: z.enum(["APPROVED", "PENDING", "SPAM"]) });

export const PATCH = route(
  { access: "session", params: idParams, body: updateSchema },
  async ({ user, params: { id }, body }) => {
    const comment = await prisma.comment.findUnique({
      where: { id },
      select: { status: true, post: { select: { authorId: true } } },
    });
    if (!comment) {
      throw notFound("Comment not found");
    }
    authorize(user, "comment:moderate", comment.post);

    const updated = await prisma.comment.update({ where: { id }, data: { status: body.status } });
    await recordAuditLog({
      userId: user.id,
      action: "comment:update_status",
      targetId: id,
      meta: { previousStatus: comment.status, newStatus: body.status },
    });

    return { comment: updated };
  },
);

export const DELETE = route({ access: "comment:delete", params: idParams }, async ({ user, params: { id } }) => {
  await prisma.comment.delete({ where: { id } });
  await recordAuditLog({ userId: user.id, action: "comment:delete", targetId: id });

  return { success: true };
});
