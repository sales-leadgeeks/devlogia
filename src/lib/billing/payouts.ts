import { billingConfig, getStripe } from "@/lib/billing/config";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

const BATCH = 50;

/**
 * Transfers the shares of authors who had no account when their plugin was sold. The key of each
 * transfer is its payout, so Stripe makes it once however often this runs.
 */
export async function transferWaitingPayouts(): Promise<{ transferred: number; failed: number }> {
  if (!billingConfig()) {
    return { transferred: 0, failed: 0 };
  }
  const waiting = await prisma.payout.findMany({
    where: {
      status: "PENDING",
      billingAccount: { status: "ACTIVE", connectAccountId: { not: null } },
      // Not for sales whose money went back.
      revenueSplits: { every: { order: { status: "PAID" } } },
    },
    orderBy: { createdAt: "asc" },
    take: BATCH,
    include: { billingAccount: { select: { connectAccountId: true } } },
  });
  let transferred = 0;
  for (const { id, amountCents, currency, billingAccount } of waiting) {
    const destination = billingAccount.connectAccountId!;
    try {
      const transfer = await getStripe().transfers.create({ amount: amountCents, currency, destination, metadata: { payoutId: id } }, { idempotencyKey: `payout-${id}` });
      await prisma.$transaction([
        prisma.payout.update({ where: { id }, data: { status: "PAID", stripeTransferId: transfer.id, connectAccountId: destination } }),
        prisma.revenueSplit.updateMany({ where: { payoutId: id }, data: { settled: true } }),
        prisma.auditLog.create({ data: { action: "billing:transferred", targetId: id, meta: { amountCents, currency } } }),
      ]);
      transferred += 1;
    } catch (error) {
      // Stays waiting. A common reason is that the balance has not arrived yet.
      logger.warn({ payoutId: id, reason: (error as Error).message }, "Could not transfer the share of an author");
    }
  }
  return { transferred, failed: waiting.length - transferred };
}
