import type { OrderStatus, Prisma } from "@prisma/client";

import { toDecimal } from "@/lib/billing/money";
import { findPage } from "@/lib/pagination";
import { prisma } from "@/lib/prisma";

export type RevenueFilter = { readonly tenantId?: string; readonly from?: Date; readonly to?: Date };

export type RevenueTotals = {
  readonly currency: string;
  readonly orders: number;
  readonly totalCents: number;
  readonly taxCents: number;
  readonly platformCents: number;
  readonly authorCents: number;
  readonly refundedOrders: number;
  readonly refundedCents: number;
};

const toWhere = ({ tenantId, from, to }: RevenueFilter): Prisma.OrderWhereInput => ({ tenantId, status: { not: "PENDING" }, createdAt: { gte: from, lte: to } });

const orderSelect = {
  id: true,
  status: true,
  totalCents: true,
  taxCents: true,
  invoiceNumber: true,
  createdAt: true,
  tenant: { select: { name: true } },
  product: { select: { currency: true, plugin: { select: { name: true } } } },
  revenueSplit: { select: { platformAmountCents: true, authorAmountCents: true, payout: { select: { status: true } } } },
} satisfies Prisma.OrderSelect;

const toRow = ({ tenant, product, revenueSplit, createdAt, ...order }: Prisma.OrderGetPayload<{ select: typeof orderSelect }>) => ({
  ...order,
  buyer: tenant.name,
  plugin: product.plugin?.name ?? "A plugin that no longer exists",
  currency: product.currency,
  platformCents: revenueSplit?.platformAmountCents ?? 0,
  authorCents: revenueSplit?.authorAmountCents ?? 0,
  /** Whether the author has their share. Null when there is no author to pay. */
  isPaidOut: revenueSplit?.payout ? revenueSplit.payout.status === "PAID" : null,
  createdAt: createdAt.toISOString(),
});
export type RevenueRow = ReturnType<typeof toRow>;

/** Sums over every order, per currency: adding dollars and rupiah would mean nothing. */
export async function revenueTotals(filter: RevenueFilter = {}): Promise<RevenueTotals[]> {
  const currencies = await prisma.product.findMany({ where: { orders: { some: toWhere(filter) } }, distinct: ["currency"], select: { currency: true }, orderBy: { currency: "asc" } });
  return Promise.all(
    currencies.map(async ({ currency }) => {
      const where = (status: OrderStatus) => ({ ...toWhere(filter), status, product: { currency } });
      const [paid, refunded, shares] = await Promise.all([
        prisma.order.aggregate({ where: where("PAID"), _count: { _all: true }, _sum: { totalCents: true, taxCents: true } }),
        prisma.order.aggregate({ where: where("REFUNDED"), _count: { _all: true }, _sum: { totalCents: true } }),
        prisma.revenueSplit.aggregate({ where: { order: where("PAID") }, _sum: { platformAmountCents: true, authorAmountCents: true } }),
      ]);
      return {
        currency,
        orders: paid._count._all,
        totalCents: paid._sum.totalCents ?? 0,
        taxCents: paid._sum.taxCents ?? 0,
        platformCents: shares._sum.platformAmountCents ?? 0,
        authorCents: shares._sum.authorAmountCents ?? 0,
        refundedOrders: refunded._count._all,
        refundedCents: refunded._sum.totalCents ?? 0,
      };
    }),
  );
}

export async function listOrders(filter: RevenueFilter, page: { readonly cursor?: string; readonly limit: number }) {
  const { items, nextCursor } = await findPage({
    ...page,
    sortBy: "createdAt",
    find: ({ where, ...options }) => prisma.order.findMany({ ...options, where: { AND: [where, toWhere(filter)] }, select: orderSelect }),
  });
  return { orders: items.map(toRow), nextCursor };
}

/** Every order as rows for a CSV file. */
export async function* orderRows(filter: RevenueFilter): AsyncGenerator<Array<string | number>> {
  yield ["order", "date", "status", "buyer", "plugin", "currency", "total", "tax", "platform", "author", "author paid", "invoice"];
  let cursor: string | undefined;
  do {
    const { orders, nextCursor } = await listOrders(filter, { cursor, limit: 100 });
    for (const order of orders) {
      const { id, createdAt, status, buyer, plugin, currency, totalCents, taxCents, platformCents, authorCents, isPaidOut, invoiceNumber } = order;
      yield [id, createdAt, status.toLowerCase(), buyer, plugin, currency, ...[totalCents, taxCents, platformCents, authorCents].map((cents) => toDecimal(cents, currency)), isPaidOut === null ? "" : isPaidOut ? "yes" : "no", invoiceNumber ?? ""];
    }
    cursor = nextCursor ?? undefined;
  } while (cursor);
}
