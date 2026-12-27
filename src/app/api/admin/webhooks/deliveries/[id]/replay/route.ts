import { after } from "next/server";

import { conflict, notFound } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { recordAuditLog } from "@/lib/audit";
import { logger } from "@/lib/logger";
import { processOutbox, replayDelivery } from "@/lib/outbox";
import { prisma } from "@/lib/prisma";
import { idParams } from "@/lib/validations/common";

/** Sends a delivery again, whether it failed for good or the receiver lost it. */
export const POST = route(
  { access: "webhook:manage", apiKeyScope: "webhooks:trigger", params: idParams },
  async ({ user, params: { id } }) => {
  if (!(await replayDelivery(id))) {
    const exists = await prisma.webhookDelivery.findUnique({ where: { id }, select: { id: true } });
    throw exists ? conflict("This delivery is being sent right now") : notFound("Delivery not found");
  }
  await recordAuditLog({ userId: user.id, action: "webhook:replay", targetId: id });

  after(async () => {
    try {
      await processOutbox();
    } catch (error) {
      logger.error({ err: error, deliveryId: id }, "Could not send the replayed webhook; the outbox job will retry");
    }
  });
  return { success: true };
},
);
