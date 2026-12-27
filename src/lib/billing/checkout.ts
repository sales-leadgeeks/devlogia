import type Stripe from "stripe";

import { conflict, notFound } from "@/lib/api/errors";
import { ensureCustomer, sellerState } from "@/lib/billing/accounts";
import { askStripe, requireBilling } from "@/lib/billing/config";
import { splitPrice } from "@/lib/billing/split";
import { hasPaidFor } from "@/lib/plugins/catalogue";
import { prisma } from "@/lib/prisma";
import { siteConfig } from "@/lib/seo";

type Buyer = { readonly tenantId: string; readonly email: string };

/** Opens Stripe's payment page for a plugin. Nothing is bought until Stripe reports the payment. */
export async function startCheckout(pluginId: string, { tenantId, email }: Buyer) {
  const { feeShare, hasAutomaticTax } = requireBilling();
  const product = await prisma.product.findFirst({
    where: { pluginId, active: true, type: "PLUGIN", plugin: { visibility: "PUBLIC" } },
    include: { plugin: { select: { name: true, summary: true, publisherTenantId: true, publisherTenant: { select: { billingAccount: true } } } } },
  });
  if (!product?.plugin) {
    throw notFound("This plugin is not for sale.");
  }
  const { plugin } = product;
  if (plugin.publisherTenantId === tenantId || (await hasPaidFor(pluginId, tenantId))) {
    throw conflict("Your organization has this plugin already.");
  }

  const seller = plugin.publisherTenant?.billingAccount ?? null;
  const { authorCents } = splitPrice(product.priceCents, feeShare, plugin.publisherTenantId !== null);
  // Without a finished account the share waits here, and is transferred later (see payouts.ts).
  const destination = sellerState(seller) === "ready" && authorCents > 0 ? seller!.connectAccountId! : null;
  // Who gets how much is settled here. A change of the fee or the publisher counts for later sales.
  const metadata = {
    tenantId,
    productId: product.id,
    sellerTenantId: plugin.publisherTenantId ?? "",
    authorCents: String(authorCents),
    connectAccountId: destination ?? "",
  };

  const params: Stripe.Checkout.SessionCreateParams = {
    mode: "payment",
    customer: await ensureCustomer(tenantId, email),
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: product.currency,
          unit_amount: product.priceCents,
          ...(hasAutomaticTax ? { tax_behavior: "exclusive" as const } : {}),
          product_data: { name: plugin.name, ...(plugin.summary ? { description: plugin.summary } : {}) },
        },
      },
    ],
    success_url: `${siteConfig.url}/admin/plugins?bought=${pluginId}`,
    cancel_url: `${siteConfig.url}/admin/plugins`,
    metadata,
    invoice_creation: { enabled: true },
    ...(hasAutomaticTax ? { automatic_tax: { enabled: true }, customer_update: { address: "auto" } } : {}),
    payment_intent_data: {
      metadata,
      // A fixed amount, so that taxes stay with the site, which has to pay them.
      ...(destination ? { transfer_data: { destination, amount: authorCents } } : {}),
    },
  };
  const session = await askStripe((stripe) => stripe.checkout.sessions.create(params));
  return { id: session.id, url: session.url };
}
