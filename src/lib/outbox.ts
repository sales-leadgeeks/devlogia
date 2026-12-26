import { WebhookDeliveryStatus } from "@prisma/client";

import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { sendWebhook, webhookEndpoints, type WebhookEvent, type WebhookResult } from "@/lib/webhooks";

/**
 * Delivers the events other code queued in `OutboxEvent`, at least once per endpoint.
 *
 * 1. Fan-out: each new event becomes one `WebhookDelivery` per configured endpoint.
 * 2. Delivery: due rows are claimed with a lease, sent, and marked delivered, rescheduled with
 *    exponential backoff, or, after the last attempt, dead. Dead rows wait for a manual replay.
 *
 * Any number of workers may run at the same time: both steps change a row only if it still is in
 * the state the worker saw.
 */

export const MAX_ATTEMPTS = 8;
/** Longer than the request timeout, so a lease only runs out when a worker died. */
const LEASE_MS = 60_000;
const BASE_DELAY_MS = 30_000;
const MAX_DELAY_MS = 6 * 60 * 60_000;
const CONCURRENCY = 5;

/** 30 s, 1 min, 2 min, ... with up to 20% jitter so that failures do not come back in one burst. */
export function retryDelayMs(attempts: number, random = Math.random()) {
  const delay = Math.min(BASE_DELAY_MS * 2 ** (attempts - 1), MAX_DELAY_MS);
  return Math.round(delay * (1 + random * 0.2));
}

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

async function claim(id: string, attempts: number, now: Date) {
  const { count } = await prisma.webhookDelivery.updateMany({
    where: {
      id,
      status: WebhookDeliveryStatus.PENDING,
      attempts,
      OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
    },
    data: { attempts: { increment: 1 }, lockedUntil: new Date(now.getTime() + LEASE_MS) },
  });
  return count === 1;
}

async function finish(id: string, attempts: number, result: WebhookResult) {
  const outcome = result.ok
    ? { status: WebhookDeliveryStatus.DELIVERED, deliveredAt: new Date() }
    : attempts >= MAX_ATTEMPTS
      ? { status: WebhookDeliveryStatus.DEAD }
      : { nextAttemptAt: new Date(Date.now() + retryDelayMs(attempts)) };

  // `attempts` identifies this claim: if the lease ran out and another worker took over, its
  // result counts and this one is dropped.
  await prisma.webhookDelivery.updateMany({
    where: { id, attempts, status: WebhookDeliveryStatus.PENDING },
    data: {
      ...outcome,
      lockedUntil: null,
      responseCode: result.status,
      lastError: result.error?.slice(0, 512) ?? null,
      durationMs: result.durationMs,
    },
  });
  return "status" in outcome ? outcome.status : WebhookDeliveryStatus.PENDING;
}

export type OutboxSummary = {
  /** Events picked up for the first time. */
  readonly events: number;
  readonly delivered: number;
  /** Failed and scheduled for another attempt. */
  readonly retrying: number;
  readonly dead: number;
};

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

  const now = new Date();
  const due = await prisma.webhookDelivery.findMany({
    where: {
      status: WebhookDeliveryStatus.PENDING,
      nextAttemptAt: { lte: now },
      OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
    },
    orderBy: { nextAttemptAt: "asc" },
    take: batchSize,
    include: { event: true },
  });

  const summary = { events, delivered: 0, retrying: 0, dead: 0 };
  const queue = [...due];
  const worker = async () => {
    for (let delivery = queue.shift(); delivery; delivery = queue.shift()) {
      if (!(await claim(delivery.id, delivery.attempts, new Date()))) {
        continue;
      }
      const attempts = delivery.attempts + 1;
      const { event } = delivery;
      const result = await send(delivery.url, { id: event.id, type: event.eventType, payload: event.payload });
      const status = await finish(delivery.id, attempts, result);

      if (status === WebhookDeliveryStatus.DELIVERED) {
        summary.delivered += 1;
        continue;
      }
      summary[status === WebhookDeliveryStatus.DEAD ? "dead" : "retrying"] += 1;
      logger.warn(
        { deliveryId: delivery.id, eventId: event.id, attempts, status, responseCode: result.status, reason: result.error },
        "Webhook delivery failed",
      );
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return summary;
}

/** Puts a delivery back in the queue with a full set of attempts. False when it does not exist. */
export async function replayDelivery(id: string) {
  const { count } = await prisma.webhookDelivery.updateMany({
    where: { id, OR: [{ status: { not: WebhookDeliveryStatus.PENDING } }, { lockedUntil: null }] },
    data: {
      status: WebhookDeliveryStatus.PENDING,
      attempts: 0,
      nextAttemptAt: new Date(),
      lockedUntil: null,
      deliveredAt: null,
    },
  });
  return count === 1;
}
