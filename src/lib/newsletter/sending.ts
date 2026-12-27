import type { Prisma } from "@prisma/client";

import { toLocale } from "@/i18n/config";
import { publiclyVisible } from "@/lib/cms/visibility";
import { isEmailEnabled, queueBulkEmail } from "@/lib/email";
import { logger } from "@/lib/logger";
import { announcementEmail, digestEmail, newsletterPostSelect } from "@/lib/newsletter/content";
import { newsletterProvider } from "@/lib/newsletter/providers";
import { oneClickUrl, unsubscribeUrl } from "@/lib/newsletter/subscribers";
import { prisma } from "@/lib/prisma";

const BATCH = 200;
/** Leaves room in the request for the other parts of the job. The next run continues. */
const TIME_BUDGET_MS = 15_000;
/** Time to notice a mistake and stop it. Emails cannot be taken back. */
const DEFAULT_DELAY_MINUTES = 10;
const delayMs = () => (process.env.NEWSLETTER_DELAY_MINUTES?.trim() ? Number(process.env.NEWSLETTER_DELAY_MINUTES) : DEFAULT_DELAY_MINUTES) * 60_000;
const WEEK_MS = 7 * 86_400_000;
const MAX_DIGEST_POSTS = 10;

const listHeaders = (subscriberId: string) => ({
  "List-Unsubscribe": `<${oneClickUrl(subscriberId)}>`,
  "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
});

/**
 * Queues the emails for new posts, a batch of subscribers at a time. Every batch moves the position in
 * the list in the same transaction, so each subscriber gets each post once, whoever runs this and
 * however often it stops half way.
 */
export async function advanceAnnouncements(now = new Date()) {
  const deadline = Date.now() + TIME_BUDGET_MS;
  const pending = await prisma.announcement.findMany({
    where: { sentAt: null, canceledAt: null, createdAt: { lte: new Date(now.getTime() - delayMs()) }, post: publiclyVisible(now) },
    orderBy: { createdAt: "asc" },
    include: { post: { select: newsletterPostSelect } },
  });

  let queued = 0;
  for (const announcement of pending) {
    let position = announcement.lastSubscriberId;
    while (Date.now() < deadline) {
      const subscribers = await prisma.subscriber.findMany({
        where: {
          status: "ACTIVE",
          frequency: "EVERY_POST",
          // People who subscribe after a post was sent do not get it.
          confirmedAt: { lte: announcement.createdAt },
          ...(position ? { id: { gt: position } } : {}),
        },
        orderBy: { id: "asc" },
        take: BATCH,
        select: { id: true, email: true, locale: true },
      });
      const last = subscribers.at(-1)?.id ?? position;
      const isDone = subscribers.length < BATCH;
      const isMine = await prisma.$transaction(async (tx) => {
        const { count } = await tx.announcement.updateMany({
          where: { id: announcement.id, lastSubscriberId: position, sentAt: null, canceledAt: null },
          data: { lastSubscriberId: last, recipients: { increment: subscribers.length }, ...(isDone ? { sentAt: now } : {}) },
        });
        if (count === 0) {
          return false;
        }
        await queueBulkEmail(
          tx,
          subscribers.map(({ id, email, locale }) => ({
            kind: "newsletter-post",
            to: email,
            subscriberId: id,
            message: announcementEmail(announcement.post, toLocale(locale), unsubscribeUrl(id, toLocale(locale))),
            headers: listHeaders(id),
          })),
        );
        return true;
      });
      // Somebody else took this batch, or it was canceled.
      if (!isMine) {
        break;
      }
      queued += subscribers.length;
      position = last;
      if (isDone) {
        break;
      }
    }
  }
  return queued;
}

/** Readers can see it, and nobody decided that subscribers should not get it. */
const isWanted = (now: Date): Prisma.PostWhereInput => ({
  AND: [publiclyVisible(now), { OR: [{ announcement: null }, { announcement: { canceledAt: null } }] }],
});

/** Posts became news when they were announced. Without an announcement the date of the post counts. */
const becameNews = (window: Prisma.DateTimeFilter): Prisma.PostWhereInput => ({
  OR: [{ announcement: { digestAt: null, createdAt: window } }, { announcement: { digestAt: window } }, { announcement: null, publishedAt: window }],
});

/** Sends what is new to everybody who wants one email a week, and nothing when there is nothing new. */
export async function sendDigests(now = new Date()) {
  if (!isEmailEnabled()) {
    return 0;
  }
  // What is newer can still be stopped. The next summary has it.
  const delay = delayMs();
  const until = new Date(now.getTime() - delay);
  const wanted = { canceledAt: null, post: publiclyVisible(now) };
  const [announced, byHand, others] = await Promise.all([
    prisma.announcement.aggregate({ _max: { createdAt: true }, where: { ...wanted, digestAt: null, createdAt: { lte: until } } }),
    prisma.announcement.aggregate({ _max: { digestAt: true }, where: { ...wanted, digestAt: { lte: until } } }),
    prisma.post.aggregate({ _max: { publishedAt: true }, where: { AND: [publiclyVisible(now), { announcement: null, publishedAt: { lte: until } }] } }),
  ]);
  const newest = Math.max(...[announced._max.createdAt, byHand._max.digestAt, others._max.publishedAt].map((date) => date?.getTime() ?? 0));
  if (newest === 0) {
    return 0;
  }
  const deadline = Date.now() + TIME_BUDGET_MS;
  const weekAgo = now.getTime() - WEEK_MS;
  const dueBefore = new Date(Math.min(newest + delay, weekAgo));

  let queued = 0;
  while (Date.now() < deadline) {
    const subscribers = await prisma.subscriber.findMany({
      where: { status: "ACTIVE", frequency: "WEEKLY", lastDigestAt: { lt: dueBefore } },
      orderBy: { lastDigestAt: "asc" },
      take: BATCH,
      select: { id: true, email: true, locale: true, lastDigestAt: true },
    });
    if (subscribers.length === 0) {
      break;
    }
    const startOf = (lastDigestAt: Date | null) => (lastDigestAt?.getTime() ?? weekAgo) - delay;
    const found = await prisma.post.findMany({
      where: { AND: [isWanted(now), becameNews({ gt: new Date(startOf(subscribers[0].lastDigestAt)), lte: until })] },
      select: { id: true, publishedAt: true, announcement: { select: { createdAt: true, digestAt: true } } },
    });
    // The newest first. So everybody gets the beginning of the same list.
    const news = found
      .map(({ id, publishedAt, announcement }) => ({ id, at: (announcement?.digestAt ?? announcement?.createdAt ?? publishedAt!).getTime() }))
      .sort((a, b) => b.at - a.at);
    const shown = await prisma.post.findMany({
      where: { id: { in: news.slice(0, MAX_DIGEST_POSTS).map(({ id }) => id) } },
      select: { ...newsletterPostSelect, id: true },
    });
    const posts = news.slice(0, MAX_DIGEST_POSTS).flatMap(({ id }) => shown.find((post) => post.id === id) ?? []);

    for (const { id, email, locale, lastDigestAt } of subscribers) {
      const count = news.filter(({ at }) => at > startOf(lastDigestAt)).length;
      const own = posts.slice(0, count);
      await prisma.$transaction(async (tx) => {
        const { count: mine } = await tx.subscriber.updateMany({ where: { id, lastDigestAt }, data: { lastDigestAt: now } });
        if (mine === 1 && own.length > 0) {
          await queueBulkEmail(tx, [
            {
              kind: "newsletter-digest",
              to: email,
              subscriberId: id,
              message: digestEmail(own, count, toLocale(locale), unsubscribeUrl(id, toLocale(locale))),
              headers: listHeaders(id),
            },
          ]);
          queued += 1;
        }
      });
    }
  }
  return queued;
}

/** Keeps the list of an external newsletter service equal to ours, if one is configured. */
export async function syncSubscribers() {
  const provider = newsletterProvider();
  if (!provider) {
    return 0;
  }
  const changed = await prisma.subscriber.findMany({
    where: { syncedAt: null, status: { in: ["ACTIVE", "UNSUBSCRIBED"] } },
    orderBy: { updatedAt: "asc" },
    take: 50,
    select: { id: true, email: true, status: true, updatedAt: true },
  });
  let synced = 0;
  for (const { id, email, status, updatedAt } of changed) {
    try {
      await provider.sync(email, status === "ACTIVE");
    } catch (error) {
      // Stays marked as changed. When the service is down, the others would fail as well.
      logger.warn({ err: error, provider: provider.name }, "The newsletter service did not take a change");
      break;
    }
    const { count } = await prisma.subscriber.updateMany({ where: { id, updatedAt }, data: { syncedAt: new Date() } });
    synced += count;
  }
  return synced;
}
