import type { Prisma } from "@prisma/client";

import { conflict, notFound, unavailable } from "@/lib/api/errors";
import { publiclyVisible } from "@/lib/cms/visibility";
import { isEmailEnabled } from "@/lib/email/transport";
import { prisma } from "@/lib/prisma";
import { readSettings } from "@/lib/settings";

const DAY_MS = 86_400_000;

type Tx = Prisma.TransactionClient;

/**
 * Announces a post that goes live for the first time, when the settings ask for it. Old and imported
 * posts are left out: nobody wants a hundred emails after an import. A post that somebody planned is new,
 * also when the scheduler comes days too late.
 */
export async function announceIfWanted(
  tx: Tx,
  post: { readonly id: string; readonly publishedAt: Date | null },
  wasScheduled: boolean,
  now = new Date(),
) {
  // It was taken offline before anybody got it. Now it is new again, with time to stop it.
  await tx.announcement.updateMany({
    where: { postId: post.id, sentAt: null, canceledAt: null, recipients: 0 },
    data: { createdAt: now, digestAt: null },
  });
  const { announcePosts } = await readSettings("newsletter");
  const isNew = wasScheduled || (post.publishedAt !== null && now.getTime() - post.publishedAt.getTime() < DAY_MS);
  if (announcePosts && isNew && isEmailEnabled()) {
    await tx.announcement.upsert({ where: { postId: post.id }, create: { postId: post.id, createdAt: now }, update: {} });
  }
}

type Actor = { readonly id: string };

/** Sends a post to the subscribers by hand. */
export async function announce(actor: Actor, postId: string) {
  if (!isEmailEnabled()) {
    throw unavailable("This site cannot send email. Set EMAIL_PROVIDER first.");
  }
  const post = await prisma.post.findFirst({
    where: { id: postId, ...publiclyVisible() },
    select: { id: true, publishedAt: true, announcement: { select: { canceledAt: true, recipients: true } } },
  });
  if (!post) {
    throw notFound("There is no published post with this ID");
  }
  if (post.announcement && (!post.announcement.canceledAt || post.announcement.recipients > 0)) {
    throw conflict("Subscribers get every post once, and this one was sent already");
  }
  return prisma.$transaction(async (tx) => {
    const announcement = await tx.announcement.upsert({
      where: { postId },
      // Weekly readers have heard about it already, when it was published.
      create: { postId, digestAt: post.publishedAt },
      update: { canceledAt: null, createdAt: new Date(), digestAt: null },
    });
    await tx.auditLog.create({ data: { userId: actor.id, action: "newsletter:announce", targetId: postId } });
    return announcement;
  });
}

/** Stops everything that waits, for example after many posts went live together. */
export async function cancelAllAnnouncements(actor: Actor) {
  return prisma.$transaction(async (tx) => {
    const waiting = await tx.announcement.findMany({ where: { sentAt: null, canceledAt: null }, select: { postId: true } });
    const { count } = await tx.announcement.updateMany({
      where: { postId: { in: waiting.map(({ postId }) => postId) }, sentAt: null, canceledAt: null },
      data: { canceledAt: new Date() },
    });
    await tx.auditLog.createMany({ data: waiting.map(({ postId }) => ({ userId: actor.id, action: "newsletter:cancel", targetId: postId })) });
    return count;
  });
}

/** Stops an announcement. Emails that are already on their way arrive. */
export async function cancelAnnouncement(actor: Actor, postId: string) {
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.announcement.updateMany({
      where: { postId, sentAt: null, canceledAt: null },
      data: { canceledAt: new Date() },
    });
    if (count === 0) {
      throw conflict("This post was sent already");
    }
    await tx.auditLog.create({ data: { userId: actor.id, action: "newsletter:cancel", targetId: postId } });
  });
}
