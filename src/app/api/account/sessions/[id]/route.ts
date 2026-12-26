import { endSessions } from "@/lib/account/sessions";
import { notFound } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { idParams } from "@/lib/validations/common";

/** Signs out one of the user's own devices. */
export const DELETE = route({ access: "session", params: idParams }, async ({ user, params: { id } }) => {
  if ((await endSessions(prisma, user.id, { id })) === 0) {
    throw notFound("This session has already ended");
  }
  await recordAuditLog({ userId: user.id, action: "auth:session_end", targetId: user.id });
  return { success: true };
});
