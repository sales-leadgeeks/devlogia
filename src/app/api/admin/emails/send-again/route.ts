import { z } from "zod";

import { route } from "@/lib/api/handler";
import { recordAuditLog } from "@/lib/audit";
import { deliverEmailsSoon, sendAgain } from "@/lib/email";

/** Queues the emails or newsletters that were given up once more. */
export const POST = route({ access: "system:manage", body: z.object({ queue: z.enum(["emails", "newsletters"]) }) }, async ({ user, body: { queue } }) => {
  const count = await sendAgain(queue === "newsletters");
  if (count > 0) {
    await recordAuditLog({ userId: user.id, action: "email:send_again", targetId: queue, meta: { count } });
    deliverEmailsSoon();
  }
  return { count };
});
