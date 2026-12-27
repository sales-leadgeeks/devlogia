import type { Metadata } from "next";

import { ConnectButton } from "@/components/admin/plugins/ConnectButton";
import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { CursorNav, EmptyList, FilterTabs } from "@/components/admin/list-controls";
import { PageHeader } from "@/components/admin/PageHeader";
import { Badge } from "@/components/ui/badge";
import { LocalTime } from "@/components/ui/local-time";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { sellerState } from "@/lib/billing/accounts";
import { billingConfig } from "@/lib/billing/config";
import { formatMoney } from "@/lib/billing/money";
import { listOrders, revenueTotals } from "@/lib/billing/revenue";
import { listOrganizations } from "@/lib/organizations";
import { isDatabaseEnabled, prisma } from "@/lib/prisma";
import { can } from "@/lib/rbac";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = buildMetadata({ title: "Sales", description: "Plugins that were sold, and who got the money." });

const SELLER = {
  none: "Connect a Stripe account to get the money for the plugins of this organization.",
  incomplete: "Stripe needs more details before it can pay this organization.",
  ready: "Stripe pays this organization its share of every sale.",
} as const;

type PageProps = { readonly searchParams: Promise<{ cursor?: string; organization?: string }> };

export default async function SalesPage({ searchParams }: PageProps) {
  const { user } = await requirePageAccess("billing:view");
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="Sales unavailable" />;
  }
  const { cursor, organization } = await searchParams;
  const config = billingConfig();
  const organizations = await listOrganizations();
  const current = organizations.find(({ id }) => id === organization) ?? organizations[0];
  const [totals, { orders, nextCursor }, account] = await Promise.all([
    revenueTotals(),
    listOrders({}, { cursor, limit: 25 }),
    prisma.billingAccount.findUnique({ where: { tenantId: current.id }, select: { connectAccountId: true, status: true } }),
  ]);
  const seller = sellerState(account);

  return (
    <div className="space-y-10">
      <PageHeader title="Sales">
        {config
          ? `Payments go through Stripe${config.isTest ? ", in test mode" : ""}. The site keeps ${Math.round(config.feeShare * 100)}% of the price of a plugin, and its author gets the rest.`
          : "Payments are not set up. Set BILLING_PROVIDER and the Stripe keys on the server to sell plugins."}
      </PageHeader>

      {totals.map(({ currency, orders: count, totalCents, taxCents, platformCents, authorCents, refundedOrders, refundedCents }) => (
        <section key={currency} aria-label={`Sales in ${currency.toUpperCase()}`} className="space-y-3">
          <dl className="grid gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2 xl:grid-cols-4">
            {[
              { label: `Sales in ${currency.toUpperCase()}`, value: formatMoney(totalCents, currency), hint: `${count} ${count === 1 ? "order" : "orders"}, taxes included` },
              { label: "Taxes", value: formatMoney(taxCents, currency), hint: "To be paid by this site" },
              { label: "Kept by this site", value: formatMoney(platformCents, currency), hint: "Without taxes" },
              { label: "For authors", value: formatMoney(authorCents, currency), hint: "Paid, or waiting for an account" },
            ].map(({ label, value, hint }) => (
              <div key={label} className="space-y-1 bg-card p-5">
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd>
                  <span className="block text-2xl font-semibold tracking-tight">{value}</span>
                  <span className="text-xs text-muted-foreground">{hint}</span>
                </dd>
              </div>
            ))}
          </dl>
          {refundedOrders > 0 ? (
            <p className="text-sm text-muted-foreground">
              Not counted: {refundedOrders} refunded {refundedOrders === 1 ? "order" : "orders"} over {formatMoney(refundedCents, currency)}.
            </p>
          ) : null}
        </section>
      ))}

      <section aria-labelledby="orders" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="orders" className="text-lg font-semibold">
            Orders
          </h2>
          {orders.length > 0 ? (
            <a href="/api/billing/revenue?format=csv" download className="text-sm underline underline-offset-4">
              Download as CSV
            </a>
          ) : null}
        </div>
        {orders.length === 0 ? (
          <EmptyList>Nothing was sold yet.</EmptyList>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {orders.map((order) => (
              <li key={order.id} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 p-4 text-sm">
                <div className="min-w-0 space-y-0.5">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {order.plugin}
                    {order.status === "REFUNDED" ? <Badge variant="warning">Refunded</Badge> : null}
                    {order.status === "PAID" && order.isPaidOut === false ? <Badge variant="info">Share is waiting</Badge> : null}
                  </p>
                  <p className="text-muted-foreground">
                    {order.buyer}, <LocalTime value={order.createdAt} />
                  </p>
                </div>
                <p className="tabular-nums">{formatMoney(order.totalCents, order.currency)}</p>
              </li>
            ))}
          </ul>
        )}
        <CursorNav cursor={cursor ?? null} nextCursor={nextCursor} href={(filters) => `/admin/marketplace/revenue?${new URLSearchParams(filters)}`} />
      </section>

      {config ? (
        <section aria-labelledby="payouts" className="space-y-4 border-t border-border pt-6">
          <h2 id="payouts" className="text-lg font-semibold">
            Getting paid
          </h2>
          {organizations.length > 1 ? (
            <FilterTabs
              label="Organization"
              tabs={organizations.map(({ id, name }) => ({ href: `/admin/marketplace/revenue?${new URLSearchParams({ organization: id })}`, label: name, isCurrent: id === current.id }))}
            />
          ) : null}
          <p className="text-sm">{SELLER[seller]}</p>
          {can(user, "billing:manage") && seller !== "ready" ? <ConnectButton tenantId={current.id} label={seller === "none" ? "Connect with Stripe" : "Go on with Stripe"} /> : null}
        </section>
      ) : null}
    </div>
  );
}
