import { DeliveryStatus } from "@prisma/client";

import { deliverDue, type QueueSummary } from "@/lib/delivery-queue";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { sendWebhook, webhookEndpoints, type WebhookEvent, type WebhookResult } from "@/lib/webhooks";

/**
 * Delivers the events other code queued in `OutboxEvent` to every configured webhook endpoint.
 *
 * Each new event first becomes one `WebhookDelivery` per endpoint, so that one broken receiver does
 * not hold up the others. `delivery-queue.ts` sends those, repeats failures and gives up in the end.
 * Dead deliveries wait for a manual replay.
 */

async function fanOut(endpoints: readonly string[], batchSize: number) {
  const events = await prisma.outboxEvent.findMany({
    where: { status: "PENDING" },
    orderBy: { createdAt: "asc" },
    take: batchSize,
    select: { id: true },
  });

  let count = 0;
  for (const { id } of events) {
    await prisma.$transaction(async (tx) => {
      const claimed = await tx.outboxEvent.updateMany({
        where: { id, status: "PENDING" },
        data: { status: "PROCESSED", processedAt: new Date() },
      });
      if (claimed.count === 0) {
        return;
      }
      if (endpoints.length > 0) {
        await tx.webhookDelivery.createMany({ data: endpoints.map((url) => ({ eventId: id, url })) });
      }
      count += 1;
    });
  }
  return count;
}

export type OutboxSummary = QueueSummary & {
  /** Events picked up for the first time. */
  readonly events: number;
};

type DeliveryColumns = { responseCode: number | null; durationMs: number; deliveredAt: Date | null };

export async function processOutbox(
  options: {
    readonly batchSize?: number;
    readonly endpoints?: readonly string[];
    readonly send?: (url: string, event: WebhookEvent) => Promise<WebhookResult>;
  } = {},
): Promise<OutboxSummary> {
  const batchSize = options.batchSize ?? 50;
  const send = options.send ?? sendWebhook;
  const events = await fanOut(options.endpoints ?? webhookEndpoints(), batchSize);

  const summary = await deliverDue(
    {
      findDue: (query) => prisma.webhookDelivery.findMany({ ...query, include: { event: true } }),
      updateMany: (query) => prisma.webhookDelivery.updateMany(query),
      async send({ url, event }) {
        const result = await send(url, { id: event.id, type: event.eventType, payload: event.payload });
        const columns: DeliveryColumns = {
          responseCode: result.status,
          durationMs: result.durationMs,
          deliveredAt: result.ok ? new Date() : null,
        };
        return { ok: result.ok, error: result.error, columns };
      },
      onFailure: ({ id, eventId }, failure) =>
        logger.warn({ deliveryId: id, eventId, ...failure }, "Webhook delivery failed"),
    },
    batchSize,
  );
  return { events, ...summary };
}

/** Puts a delivery back in the queue with a full set of attempts. False when it is not possible. */
export async function replayDelivery(id: string) {
  const { count } = await prisma.webhookDelivery.updateMany({
    where: { id, OR: [{ status: { not: DeliveryStatus.PENDING } }, { lockedUntil: null }] },
    data: {
      status: DeliveryStatus.PENDING,
      attempts: 0,
      nextAttemptAt: new Date(),
      lockedUntil: null,
      deliveredAt: null,
    },
  });
  return count === 1;
}
