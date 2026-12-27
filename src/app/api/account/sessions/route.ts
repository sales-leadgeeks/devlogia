import { signOutEverywhere } from "@/lib/account/sessions";
import { route } from "@/lib/api/handler";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/prisma";

/** Signs out every device, this one included. */
export const DELETE = route({ access: "session" }, async ({ user }) => {
  const count = await prisma.$transaction((tx) => signOutEverywhere(tx, user.id));
  await recordAuditLog({ userId: user.id, action: "auth:sign_out_everywhere", targetId: user.id, meta: { count } });
  return { success: true, count };
});
