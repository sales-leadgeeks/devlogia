import { DeliveryStatus } from "@prisma/client";

import { prisma } from "@/lib/prisma";

export type QueueState = {
  readonly name: string;
  /** Due now and not sent yet. */
  readonly waiting: number;
  /** Age of the oldest one that is due, in minutes. */
  readonly oldestMinutes: number | null;
  /** Given up after all attempts. */
  readonly dead: number;
};

const minutesSince = (date: Date | undefined, now: Date) => (date ? Math.max(0, Math.round((now.getTime() - date.getTime()) / 60_000)) : null);

/** How much work the background jobs have in front of them. */
export async function readQueues(now = new Date()): Promise<QueueState[]> {
  const due = { status: DeliveryStatus.PENDING, nextAttemptAt: { lte: now } };
  const oldest = { orderBy: { nextAttemptAt: "asc" }, select: { nextAttemptAt: true } } as const;
  const dead = { where: { status: DeliveryStatus.DEAD } };
  const [webhooks, webhook, deadWebhooks, emails, email, deadEmails, newsletters, newsletter, scheduled] = await Promise.all([
    prisma.webhookDelivery.count({ where: due }),
    prisma.webhookDelivery.findFirst({ where: due, ...oldest }),
    prisma.webhookDelivery.count(dead),
    prisma.emailMessage.count({ where: { ...due, isBulk: false } }),
    prisma.emailMessage.findFirst({ where: { ...due, isBulk: false }, ...oldest }),
    prisma.emailMessage.count(dead),
    prisma.emailMessage.count({ where: { ...due, isBulk: true } }),
    prisma.emailMessage.findFirst({ where: { ...due, isBulk: true }, ...oldest }),
    prisma.post.findMany({
      where: { status: "SCHEDULED", publishedAt: { lte: now } },
      orderBy: { publishedAt: "asc" },
      select: { publishedAt: true },
      take: 100,
    }),
  ]);
  return [
    { name: "Webhooks", waiting: webhooks, oldestMinutes: minutesSince(webhook?.nextAttemptAt, now), dead: deadWebhooks },
    { name: "Emails", waiting: emails, oldestMinutes: minutesSince(email?.nextAttemptAt, now), dead: deadEmails },
    { name: "Newsletters", waiting: newsletters, oldestMinutes: minutesSince(newsletter?.nextAttemptAt, now), dead: 0 },
    { name: "Scheduled posts", waiting: scheduled.length, oldestMinutes: minutesSince(scheduled[0]?.publishedAt ?? undefined, now), dead: 0 },
  ];
}
