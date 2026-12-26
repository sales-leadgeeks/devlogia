import { notFound } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { idParams } from "@/lib/validations/common";

/** Forgets a person completely. To only stop the emails, they unsubscribe themselves. */
export const DELETE = route({ access: "newsletter:manage", params: idParams }, async ({ user, params: { id } }) => {
  const { count } = await prisma.subscriber.deleteMany({ where: { id } });
  if (count === 0) {
    throw notFound("Subscriber not found");
  }
  // Without the address: it was just deleted for good.
  await recordAuditLog({ userId: user.id, action: "newsletter:delete_subscriber", targetId: id });
  return { success: true };
});
