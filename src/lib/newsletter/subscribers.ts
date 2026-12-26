import type { SubscriptionFrequency } from "@prisma/client";

import { queueEmail, type EmailMessage } from "@/lib/email";
import { prisma } from "@/lib/prisma";
import { readSignedValue, signValue } from "@/lib/security/signed-link";
import { siteConfig } from "@/lib/seo";

/** One email per address and hour, however often somebody sends the form. */
const RESEND_AFTER_MS = 60 * 60_000;

const linkTo = (path: string, purpose: "newsletter-confirm" | "newsletter", id: string) =>
  `${siteConfig.url}${path}?token=${signValue(purpose, id)}`;

export const unsubscribeUrl = (id: string) => linkTo("/unsubscribe/newsletter", "newsletter", id);
/** For the button that mail programs show next to the sender. They send a POST request. */
export const oneClickUrl = (id: string) => linkTo("/api/unsubscribe/newsletter", "newsletter", id);

const confirmationEmail = (id: string): EmailMessage => ({
  subject: `Confirm your subscription to ${siteConfig.name}`,
  heading: "Please confirm your subscription",
  paragraphs: [`Somebody, hopefully you, asked to get new articles from ${siteConfig.name} at this address.`],
  action: { label: "Confirm subscription", url: linkTo("/subscribe/confirm", "newsletter-confirm", id) },
  footer: "If it was not you, do nothing. Without the confirmation you will not hear from us again.",
});

type Request = { readonly email: string; readonly frequency: SubscriptionFrequency; readonly locale: string };

/**
 * Starts a subscription. Nothing is sent to an address before its owner confirms it. The caller
 * cannot tell whether the address was known: that would reveal who reads the newsletter.
 */
export async function requestSubscription({ email, frequency, locale }: Request, now = new Date()) {
  await prisma.$transaction(async (tx) => {
    const existing = await tx.subscriber.findUnique({ where: { email } });
    if (existing?.status === "ACTIVE") {
      // Somebody who knows the address must not change what its owner chose.
      return;
    }
    if (existing?.confirmationSentAt && now.getTime() - existing.confirmationSentAt.getTime() < RESEND_AFTER_MS) {
      await tx.subscriber.update({ where: { email }, data: { frequency, locale } });
      return;
    }
    const data = { status: "PENDING", frequency, locale, confirmationSentAt: now } as const;
    const { id } = await tx.subscriber.upsert({ where: { email }, create: { email, ...data }, update: data });
    await queueEmail(tx, { kind: "newsletter-confirm", to: email, message: confirmationEmail(id) });
  });
}

/** False when the link is made up, or the address was unsubscribed after the link was sent. */
export async function confirmSubscription(token: string, now = new Date()) {
  const id = readSignedValue("newsletter-confirm", token);
  const subscriber = id ? await prisma.subscriber.findUnique({ where: { id } }) : null;
  if (!subscriber || subscriber.status === "UNSUBSCRIBED") {
    return false;
  }
  await prisma.subscriber.updateMany({
    where: { id: subscriber.id, status: "PENDING" },
    // The first digest covers what appears from now on.
    data: { status: "ACTIVE", confirmedAt: now, lastDigestAt: now, syncedAt: null },
  });
  return true;
}

export async function findSubscriber(token: string) {
  const id = readSignedValue("newsletter", token);
  return id ? prisma.subscriber.findUnique({ where: { id }, select: { id: true, email: true, status: true, frequency: true } }) : null;
}

export async function unsubscribe(id: string, now = new Date()) {
  await prisma.$transaction([
    prisma.subscriber.updateMany({
      where: { id, status: { not: "UNSUBSCRIBED" } },
      data: { status: "UNSUBSCRIBED", unsubscribedAt: now, syncedAt: null },
    }),
    // What is already waiting must not go out any more.
    prisma.emailMessage.deleteMany({ where: { subscriberId: id, status: "PENDING" } }),
  ]);
}

export async function changeFrequency(id: string, frequency: SubscriptionFrequency, now = new Date()) {
  await prisma.subscriber.updateMany({ where: { id, status: "ACTIVE" }, data: { frequency, lastDigestAt: now } });
}
