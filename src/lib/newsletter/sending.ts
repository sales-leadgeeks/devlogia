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
  const delay = process.env.NEWSLETTER_DELAY_MINUTES?.trim() ? Number(process.env.NEWSLETTER_DELAY_MINUTES) : DEFAULT_DELAY_MINUTES;
  const pending = await prisma.announcement.findMany({
    where: { sentAt: null, canceledAt: null, createdAt: { lte: new Date(now.getTime() - delay * 60_000) }, post: publiclyVisible(now) },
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

/** Sends what is new to everybody who wants one email a week, and nothing when there is nothing new. */
export async function sendDigests(now = new Date()) {
  const newest = await prisma.post.findFirst({
    where: publiclyVisible(now),
    orderBy: { publishedAt: "desc" },
    select: { publishedAt: true },
  });
  if (!newest?.publishedAt || !isEmailEnabled()) {
    return 0;
  }
  const deadline = Date.now() + TIME_BUDGET_MS;
  const weekAgo = new Date(now.getTime() - WEEK_MS);
  const dueBefore = newest.publishedAt < weekAgo ? newest.publishedAt : weekAgo;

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
    const since = subscribers[0].lastDigestAt ?? weekAgo;
    const posts = await prisma.post.findMany({
      where: { AND: [publiclyVisible(now), { publishedAt: { gt: since } }] },
      orderBy: { publishedAt: "desc" },
      take: MAX_DIGEST_POSTS,
      select: { ...newsletterPostSelect, publishedAt: true },
    });

    for (const { id, email, locale, lastDigestAt } of subscribers) {
      const news = posts.filter(({ publishedAt }) => publishedAt! > lastDigestAt!);
      await prisma.$transaction(async (tx) => {
        const { count } = await tx.subscriber.updateMany({ where: { id, lastDigestAt }, data: { lastDigestAt: now } });
        if (count === 1 && news.length > 0) {
          await queueBulkEmail(tx, [
            {
              kind: "newsletter-digest",
              to: email,
              subscriberId: id,
              message: digestEmail(news, toLocale(locale), unsubscribeUrl(id, toLocale(locale))),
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
