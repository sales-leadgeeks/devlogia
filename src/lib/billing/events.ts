import { Prisma } from "@prisma/client";
import type Stripe from "stripe";

import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

type Tx = Prisma.TransactionClient;
export type EventOutcome = "done" | "ignored" | "duplicate";

const idOf = (value: string | { readonly id: string } | null | undefined) => (typeof value === "string" ? value : (value?.id ?? null));

const audit = (tx: Tx, action: string, targetId: string, meta: Prisma.InputJsonObject) =>
  tx.auditLog.create({ data: { action: `billing:${action}`, targetId, meta } });

/** Records a payment, installs the plugin and notes what the author gets. */
async function recordPayment(tx: Tx, session: Stripe.Checkout.Session): Promise<EventOutcome> {
  const { tenantId, productId, sellerTenantId, connectAccountId, authorCents: share } = session.metadata ?? {};
  const paymentIntentId = idOf(session.payment_intent);
  // Some ways to pay need days. Stripe reports the money with another event.
  if (!tenantId || !productId || !paymentIntentId || session.payment_status !== "paid") {
    return "ignored";
  }
  const product = await tx.product.findUnique({ where: { id: productId }, select: { pluginId: true, priceCents: true, currency: true } });
  const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { id: true } });
  if (!product || !tenant) {
    throw new Error(`Payment ${paymentIntentId} is for product ${productId} of organization ${tenantId}, which do not exist`);
  }
  if (await tx.order.findUnique({ where: { paymentIntentId }, select: { id: true } })) {
    return "duplicate";
  }

  const subtotal = session.amount_subtotal ?? product.priceCents;
  const taxCents = session.total_details?.amount_tax ?? 0;
  // What the checkout promised, see checkout.ts.
  const authorCents = sellerTenantId ? Math.min(Math.max(Number(share) || 0, 0), subtotal) : 0;
  const authorShare = subtotal > 0 ? authorCents / subtotal : 0;
  const buyerAccount = await tx.billingAccount.upsert({ where: { tenantId }, create: { tenantId }, update: {} });

  const order = await tx.order.create({
    data: {
      tenantId,
      productId,
      billingAccountId: buyerAccount.id,
      unitPriceCents: subtotal,
      taxCents,
      totalCents: session.amount_total ?? subtotal + taxCents,
      status: "PAID",
      paymentIntentId,
      invoiceNumber: idOf(session.invoice),
      metadata: { checkoutSessionId: session.id },
    },
  });

  let payoutId: string | null = null;
  if (sellerTenantId && authorCents > 0) {
    const sellerAccount = await tx.billingAccount.upsert({ where: { tenantId: sellerTenantId }, create: { tenantId: sellerTenantId }, update: {} });
    const payout = await tx.payout.create({
      data: {
        billingAccountId: sellerAccount.id,
        connectAccountId: connectAccountId ?? "",
        amountCents: authorCents,
        currency: session.currency ?? product.currency,
        // With an account at the time of the payment, Stripe has transferred it already.
        status: connectAccountId ? "PAID" : "PENDING",
        metadata: { orderId: order.id },
      },
    });
    payoutId = payout.id;
  }
  await tx.revenueSplit.create({
    data: {
      orderId: order.id,
      payoutId,
      platformPct: 1 - authorShare,
      authorPct: authorShare,
      tenantPct: 0,
      platformAmountCents: subtotal - authorCents,
      authorAmountCents: authorCents,
      tenantAmountCents: 0,
      settled: Boolean(connectAccountId) || payoutId === null,
    },
  });
  if (product.pluginId) {
    const where = { pluginId_tenantId: { pluginId: product.pluginId, tenantId } };
    await tx.pluginInstall.upsert({ where, create: { pluginId: product.pluginId, tenantId }, update: { status: "ACTIVE" } });
  }
  await audit(tx, "paid", order.id, { tenantId, productId, totalCents: order.totalCents });
  return "done";
}

/** A payment that was returned completely ends the use of the plugin. */
async function recordRefund(tx: Tx, charge: Stripe.Charge): Promise<EventOutcome> {
  const paymentIntentId = idOf(charge.payment_intent);
  const order = paymentIntentId
    ? await tx.order.findUnique({ where: { paymentIntentId }, include: { product: true, revenueSplit: { include: { payout: true } } } })
    : null;
  if (!order && charge.metadata?.productId) {
    // Ours, but its payment has not been recorded yet. Stripe keeps no order, and repeats what fails.
    throw new Error("A refund arrived before its payment");
  }
  if (!order || order.status === "REFUNDED") {
    return "ignored";
  }
  if (!charge.refunded) {
    await audit(tx, "partly_refunded", order.id, { refundedCents: charge.amount_refunded });
    return "done";
  }
  await tx.order.update({ where: { id: order.id }, data: { status: "REFUNDED" } });
  const payout = order.revenueSplit?.payout;
  if (payout?.status === "PENDING") {
    // Nobody got it yet, and now nobody will.
    await tx.payout.update({ where: { id: payout.id }, data: { status: "FAILED", metadata: { orderId: order.id, reason: "refunded" } } });
  }
  if (order.product.pluginId) {
    await tx.pluginInstall.updateMany({ where: { pluginId: order.product.pluginId, tenantId: order.tenantId }, data: { status: "DISABLED" } });
  }
  await audit(tx, "refunded", order.id, { refundedCents: charge.amount_refunded, authorHasMoney: payout?.status === "PAID" });
  return "done";
}

/** Stripe checked an author's account, or wants to know more. */
async function updateSeller(tx: Tx, account: Stripe.Account): Promise<EventOutcome> {
  const isReady = Boolean(account.charges_enabled && account.payouts_enabled);
  const { count } = await tx.billingAccount.updateMany({
    where: { connectAccountId: account.id },
    data: { status: isReady ? "ACTIVE" : account.details_submitted ? "RESTRICTED" : "INACTIVE" },
  });
  return count > 0 ? "done" : "ignored";
}

function apply(tx: Tx, event: Stripe.Event): Promise<EventOutcome> | EventOutcome {
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      return recordPayment(tx, event.data.object);
    case "charge.refunded":
      return recordRefund(tx, event.data.object);
    case "account.updated":
      return updateSeller(tx, event.data.object);
    default:
      return "ignored";
  }
}

/**
 * Applies an event exactly once. Its ID is stored in the same transaction as its effects: a repeated
 * delivery finds it and changes nothing, and after a failure it is not there, so Stripe's next
 * attempt starts from the beginning.
 */
export async function handleStripeEvent(event: Stripe.Event): Promise<EventOutcome> {
  try {
    const outcome = await prisma.$transaction(
      async (tx) => {
        await tx.stripeEvent.create({ data: { id: event.id, type: event.type, createdAt: new Date(event.created * 1_000) } });
        return apply(tx, event);
      },
      { timeout: 15_000 },
    );
    logger.info({ eventId: event.id, type: event.type, outcome }, "Stripe event handled");
    return outcome;
  } catch (error) {
    // Only for the event itself. Any other conflict is a failure, which Stripe has to repeat.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002" && error.meta?.modelName === "StripeEvent") {
      return "duplicate";
    }
    throw error;
  }
}
