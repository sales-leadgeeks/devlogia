import type { BillingAccount } from "@prisma/client";

import { askStripe } from "@/lib/billing/config";
import { prisma } from "@/lib/prisma";
import { siteConfig } from "@/lib/seo";

const accountOf = (tenantId: string) => prisma.billingAccount.upsert({ where: { tenantId }, create: { tenantId }, update: {} });

/** The customer in Stripe who buys for an organization. */
export async function ensureCustomer(tenantId: string, email: string): Promise<string> {
  const account = await accountOf(tenantId);
  if (account.stripeCustomerId) {
    return account.stripeCustomerId;
  }
  const { name } = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { name: true } });
  // The key makes Stripe return the same customer when two people buy at the same moment.
  const customer = await askStripe((stripe) =>
    stripe.customers.create({ email, name, metadata: { tenantId } }, { idempotencyKey: `customer-${account.id}` }),
  );
  await prisma.billingAccount.update({ where: { id: account.id }, data: { stripeCustomerId: customer.id } });
  return customer.id;
}

export type SellerState = "none" | "incomplete" | "ready";

export const sellerState = (account: Pick<BillingAccount, "connectAccountId" | "status"> | null): SellerState =>
  !account?.connectAccountId ? "none" : account.status === "ACTIVE" ? "ready" : "incomplete";

/** Opens the pages where Stripe asks who gets the money. They can be opened again until all is said. */
export async function startOnboarding(tenantId: string, email: string) {
  const account = await accountOf(tenantId);
  let { connectAccountId } = account;
  if (!connectAccountId) {
    const { name } = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { name: true } });
    const created = await askStripe((stripe) =>
      stripe.accounts.create(
        { type: "express", email, business_profile: { name, product_description: "Plugins" }, metadata: { tenantId } },
        { idempotencyKey: `connect-${account.id}` },
      ),
    );
    connectAccountId = created.id;
    // It counts as ready only when Stripe says so, see `account.updated` in events.ts.
    await prisma.billingAccount.update({ where: { id: account.id }, data: { connectAccountId, status: "INACTIVE" } });
  }
  const back = `${siteConfig.url}/admin/marketplace/revenue`;
  const destination = connectAccountId;
  const link = await askStripe((stripe) =>
    stripe.accountLinks.create({ account: destination, type: "account_onboarding", refresh_url: back, return_url: back }),
  );
  return { url: link.url };
}
