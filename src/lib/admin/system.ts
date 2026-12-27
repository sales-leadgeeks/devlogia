import { DeliveryStatus, type Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";

export type QueueState = {
  readonly name: string;
  /** Not sent yet, due or waiting for the next attempt. */
  readonly waiting: number;
  /** Of these, how many failed at least once. */
  readonly failing: number;
  /** How long the oldest one has waited since it was created, in minutes. */
  readonly oldestMinutes: number | null;
  /** Given up after all attempts. */
  readonly dead: number;
  /** Of these, how many can be sent again. */
  readonly repeatable: number;
  /** Why the latest one failed that waits or was given up. */
  readonly lastError: string | null;
};

const minutesSince = (date: Date | null | undefined, now: Date) => (date ? Math.max(0, Math.round((now.getTime() - date.getTime()) / 60_000)) : null);

async function readEmails(name: string, isBulk: boolean, now: Date): Promise<QueueState> {
  const waiting = { status: DeliveryStatus.PENDING, isBulk };
  const dead = { status: DeliveryStatus.DEAD, isBulk };
  const [count, failing, oldest, deadCount, repeatable, last] = await Promise.all([
    prisma.emailMessage.count({ where: waiting }),
    prisma.emailMessage.count({ where: { ...waiting, attempts: { gt: 0 } } }),
    prisma.emailMessage.findFirst({ where: waiting, orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
    prisma.emailMessage.count({ where: dead }),
    prisma.emailMessage.count({ where: { ...dead, content: { not: null } } }),
    prisma.emailMessage.findFirst({
      where: { isBulk, status: { in: [DeliveryStatus.PENDING, DeliveryStatus.DEAD] }, lastError: { not: null } },
      orderBy: { updatedAt: "desc" },
      select: { lastError: true },
    }),
  ]);
  return { name, waiting: count, failing, oldestMinutes: minutesSince(oldest?.createdAt, now), dead: deadCount, repeatable, lastError: last?.lastError ?? null };
}

async function readWebhooks(now: Date): Promise<QueueState> {
  const waiting: Prisma.WebhookDeliveryWhereInput = { status: DeliveryStatus.PENDING };
  const [count, failing, oldest, dead, last] = await Promise.all([
    prisma.webhookDelivery.count({ where: waiting }),
    prisma.webhookDelivery.count({ where: { ...waiting, attempts: { gt: 0 } } }),
    prisma.webhookDelivery.findFirst({ where: waiting, orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
    prisma.webhookDelivery.count({ where: { status: DeliveryStatus.DEAD } }),
    prisma.webhookDelivery.findFirst({
      where: { status: { in: [DeliveryStatus.PENDING, DeliveryStatus.DEAD] }, lastError: { not: null } },
      orderBy: { updatedAt: "desc" },
      select: { lastError: true },
    }),
  ]);
  // The console has a page of its own to send them again, one by one.
  return { name: "Webhooks", waiting: count, failing, oldestMinutes: minutesSince(oldest?.createdAt, now), dead, repeatable: 0, lastError: last?.lastError ?? null };
}

async function readScheduledPosts(now: Date): Promise<QueueState> {
  const due = { status: "SCHEDULED", publishedAt: { lte: now } } as const;
  const [waiting, oldest] = await Promise.all([
    prisma.post.count({ where: due }),
    prisma.post.findFirst({ where: due, orderBy: { publishedAt: "asc" }, select: { publishedAt: true } }),
  ]);
  return { name: "Scheduled posts", waiting, failing: 0, oldestMinutes: minutesSince(oldest?.publishedAt, now), dead: 0, repeatable: 0, lastError: null };
}

/** How much work the background jobs have in front of them. */
export const readQueues = (now = new Date()): Promise<QueueState[]> =>
  Promise.all([readWebhooks(now), readEmails("Emails", false, now), readEmails("Newsletters", true, now), readScheduledPosts(now)]);
