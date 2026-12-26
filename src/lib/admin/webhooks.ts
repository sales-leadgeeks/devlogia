import type { WebhookDeliveryStatus } from "@prisma/client";

import { MAX_ATTEMPTS } from "@/lib/outbox";
import { findPage } from "@/lib/pagination";
import { prisma } from "@/lib/prisma";

/**
 * Many services put the credential into the webhook URL itself. Administrators see enough to tell
 * endpoints apart, not enough to use them.
 */
export function maskEndpoint(url: string) {
  const { host, pathname, search } = new URL(url);
  const rest = `${pathname}${search}`.replace(/\/$/, "");
  return rest ? `${host}/…${rest.slice(-4)}` : host;
}

type ListOptions = { readonly status?: WebhookDeliveryStatus; readonly cursor?: string | null; readonly limit: number };

export async function listDeliveries({ status, cursor, limit }: ListOptions) {
  const { items, nextCursor } = await findPage({
    cursor,
    limit,
    sortBy: "createdAt",
    find: ({ where, ...page }) =>
      prisma.webhookDelivery.findMany({
        ...page,
        where: { ...where, status },
        include: { event: { select: { eventType: true } } },
      }),
  });
  return {
    nextCursor,
    deliveries: items.map((delivery) => ({
      id: delivery.id,
      eventId: delivery.eventId,
      event: delivery.event.eventType,
      endpoint: maskEndpoint(delivery.url),
      status: delivery.status,
      attempts: delivery.attempts,
      maxAttempts: MAX_ATTEMPTS,
      responseCode: delivery.responseCode,
      error: delivery.lastError,
      durationMs: delivery.durationMs,
      nextAttemptAt: delivery.status === "PENDING" ? delivery.nextAttemptAt.toISOString() : null,
      deliveredAt: delivery.deliveredAt?.toISOString() ?? null,
      createdAt: delivery.createdAt.toISOString(),
    })),
  };
}

export type WebhookDeliveryItem = Awaited<ReturnType<typeof listDeliveries>>["deliveries"][number];
