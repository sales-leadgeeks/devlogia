import type { Prisma } from "@prisma/client";
import { after } from "next/server";

import { deliverDue, type QueueSummary } from "@/lib/delivery-queue";
import { renderEmail, type EmailMessage, type RenderedEmail } from "@/lib/email/message";
import { emailTransport, isEmailEnabled } from "@/lib/email/transport";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { decrypt, encrypt } from "@/lib/security/encryption";
import { siteConfig } from "@/lib/seo";

export { isEmailEnabled };
export type { EmailMessage } from "@/lib/email/message";

type Database = Pick<Prisma.TransactionClient, "emailMessage">;

/**
 * Queues an email. Pass the transaction that makes the change the email is about: either both
 * happen or neither. Call `deliverEmailsSoon()` after the commit. Without a provider nothing is
 * queued: a reset link that arrives weeks later, once email works, would only confuse people.
 */
export async function queueEmail(
  db: Database,
  email: {
    /** What the email is about, for logs and statistics: `password-reset`. */
    readonly kind: string;
    readonly to: string;
    readonly message: EmailMessage | RenderedEmail;
  },
) {
  if (!isEmailEnabled()) {
    logger.warn({ kind: email.kind }, "Email is not configured, so nothing was sent. Set EMAIL_PROVIDER.");
    return;
  }
  const { message } = email;
  const rendered = "html" in message ? message : renderEmail(message, siteConfig.name);
  await db.emailMessage.create({
    data: { kind: email.kind, recipient: email.to, content: encrypt("email", JSON.stringify(rendered)) },
  });
}

/** Sends due emails and repeats failed ones. */
export async function processEmails(batchSize = 50): Promise<QueueSummary> {
  const transport = emailTransport();
  if (!transport) {
    return { delivered: 0, retrying: 0, dead: 0 };
  }

  return deliverDue(
    {
      findDue: (query) => prisma.emailMessage.findMany(query),
      updateMany: (query) => prisma.emailMessage.updateMany(query),
      async send({ id, recipient, content }) {
        let rendered: RenderedEmail;
        try {
          rendered = JSON.parse(decrypt("email", content ?? "")) as RenderedEmail;
        } catch {
          return { ok: false, error: "The content cannot be read any more", isPermanent: true };
        }
        const result = await transport.send({ ...rendered, id, to: recipient });
        // The content is only needed until it is sent, and it may contain a sign-in link.
        const isFinished = result.ok || result.isPermanent;
        return { ...result, columns: isFinished ? { content: null, ...(result.ok ? { sentAt: new Date() } : {}) } : {} };
      },
      onFailure: ({ id, kind }, failure) => logger.warn({ emailId: id, kind, ...failure }, "Email delivery failed"),
    },
    batchSize,
  );
}

/** Sends what was just queued once the response is out. The outbox job repeats what fails. */
export function deliverEmailsSoon() {
  after(async () => {
    try {
      await processEmails();
    } catch (error) {
      logger.error({ err: error }, "Could not send emails; the outbox job will retry");
    }
  });
}
