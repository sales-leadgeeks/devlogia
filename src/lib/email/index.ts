import type { Prisma } from "@prisma/client";
import { after } from "next/server";

import { deliverDue, deliverDueTogether, type QueueSummary } from "@/lib/delivery-queue";
import { renderEmail, type EmailMessage, type RenderedEmail } from "@/lib/email/message";
import { emailTransport, isEmailEnabled, MAX_BATCH } from "@/lib/email/transport";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { decrypt, encrypt } from "@/lib/security/encryption";
import { siteConfig } from "@/lib/seo";

export { isEmailEnabled };
export type { EmailMessage } from "@/lib/email/message";

/** Deleted accounts have an address here. RFC 2606 keeps it from ever existing. */
export const DELETED_DOMAIN = "deleted.invalid";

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
    readonly message: EmailMessage;
    /** Extra headers, such as `Reply-To`. */
    readonly headers?: Readonly<Record<string, string>>;
  },
) {
  if (!isEmailEnabled()) {
    logger.warn({ kind: email.kind }, "Email is not configured, so nothing was sent. Set EMAIL_PROVIDER.");
    return;
  }
  if (email.to.endsWith(`@${DELETED_DOMAIN}`)) {
    // The account was deleted, and nobody is there to read it.
    return;
  }
  const rendered = { ...renderEmail(email.message, siteConfig.name), ...(email.headers ? { headers: email.headers } : {}) };
  await db.emailMessage.create({
    data: { kind: email.kind, recipient: email.to, content: encrypt("email", JSON.stringify(rendered)) },
  });
}

type BulkEmail = {
  readonly kind: string;
  readonly to: string;
  readonly subscriberId: string;
  readonly message: EmailMessage;
  readonly headers: Readonly<Record<string, string>>;
};

/** Queues a newsletter for many people. These wait until everything somebody is waiting for is sent. */
export async function queueBulkEmail(db: Database, emails: readonly BulkEmail[]) {
  await db.emailMessage.createMany({
    data: emails.map(({ kind, to, subscriberId, message, headers }) => ({
      kind,
      recipient: to,
      subscriberId,
      isBulk: true,
      content: encrypt("email", JSON.stringify({ ...renderEmail(message, siteConfig.name), headers })),
    })),
  });
}

/** Leaves time for the rest of the job. What is left goes out with the next run. */
const BULK_BUDGET_MS = 20_000;

/** Sends queued newsletters, a hundred per request to the provider. */
export async function processBulkEmails(): Promise<QueueSummary> {
  const total = { delivered: 0, retrying: 0, dead: 0 };
  const transport = emailTransport();
  if (!transport) {
    return total;
  }
  const deadline = Date.now() + BULK_BUDGET_MS;
  for (;;) {
    const { claimed, ...summary } = await deliverDueTogether(
      {
        findDue: ({ where, ...query }) => prisma.emailMessage.findMany({ ...query, where: { ...where, isBulk: true } }),
        updateMany: (query) => prisma.emailMessage.updateMany(query),
        async sendAll(rows) {
          const results = await transport.sendBatch(
            rows.map(({ id, recipient, content }) => ({
              ...(JSON.parse(decrypt("email", content ?? "")) as RenderedEmail),
              id,
              to: recipient,
            })),
          );
          return results.map((result) => ({
            ...result,
            columns: result.ok || result.isPermanent ? { content: null, ...(result.ok ? { sentAt: new Date() } : {}) } : {},
          }));
        },
        onFailure: ({ id, kind }, failure) => logger.warn({ emailId: id, kind, ...failure }, "Email delivery failed"),
      },
      MAX_BATCH,
    );
    total.delivered += summary.delivered;
    total.retrying += summary.retrying;
    total.dead += summary.dead;
    // After a failed batch the provider has a problem. The next run tries again.
    if (claimed < MAX_BATCH || summary.retrying > 0 || Date.now() > deadline) {
      return total;
    }
  }
}

/** Sends due emails and repeats failed ones. */
export async function processEmails(batchSize = 50): Promise<QueueSummary> {
  const transport = emailTransport();
  if (!transport) {
    return { delivered: 0, retrying: 0, dead: 0 };
  }

  return deliverDue(
    {
      findDue: ({ where, ...query }) => prisma.emailMessage.findMany({ ...query, where: { ...where, isBulk: false } }),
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
