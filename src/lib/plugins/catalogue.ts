import type { Prisma } from "@prisma/client";
import type { z } from "zod";

import { conflict, forbidden, HttpError, notFound } from "@/lib/api/errors";
import { billingConfig } from "@/lib/billing/config";
import { isBetaModuleEnabled } from "@/lib/feature-flags";
import { findOrganization } from "@/lib/organizations";
import { findPage } from "@/lib/pagination";
import { prisma } from "@/lib/prisma";
import { can } from "@/lib/rbac";
import { slugify } from "@/lib/utils";
import type { pluginSchema, pluginUpdateSchema } from "@/lib/validations/plugin";

type Actor = NonNullable<Parameters<typeof can>[0]>;

/** Plugins can be bought when the marketplace is on and payments are set up. */
export const isSelling = () => isBetaModuleEnabled("marketplace") && billingConfig() !== null;

const select = (tenantId: string) =>
  ({
    id: true,
    slug: true,
    name: true,
    version: true,
    summary: true,
    visibility: true,
    repositoryUrl: true,
    websiteUrl: true,
    publisherTenantId: true,
    createdAt: true,
    installs: { where: { tenantId, status: "ACTIVE" }, select: { id: true } },
    products: {
      where: { type: "PLUGIN" },
      select: { id: true, active: true, priceCents: true, currency: true, orders: { where: { tenantId, status: "PAID" }, take: 1, select: { id: true } } },
    },
  }) satisfies Prisma.PluginSelect;

type Row = Prisma.PluginGetPayload<{ select: ReturnType<typeof select> }>;

export type Price = { readonly cents: number; readonly currency: string };

const toEntry = ({ installs, products, createdAt, publisherTenantId, ...plugin }: Row, tenantId: string) => {
  const offer = products.find(({ active }) => active);
  const isOwn = publisherTenantId === tenantId;
  return {
    ...plugin,
    publisherTenantId,
    addedAt: createdAt.toISOString(),
    price: offer ? ({ cents: offer.priceCents, currency: offer.currency } satisfies Price) : null,
    isInstalled: installs.length > 0,
    /** Free, one's own, or paid for. */
    canInstall: !offer || isOwn || products.some(({ orders }) => orders.length > 0),
  };
};
export type CatalogueEntry = ReturnType<typeof toEntry>;

type ListOptions = { readonly tenantId: string; readonly withPrivate: boolean; readonly search?: string; readonly cursor?: string; readonly limit: number };

/** Public plugins, private ones of the organization, and what it uses already, so that nobody loses what they paid for. */
const visibleTo = (tenantId: string): Prisma.PluginWhereInput => ({
  OR: [
    { visibility: "PUBLIC" },
    { publisherTenantId: tenantId },
    { installs: { some: { tenantId, status: "ACTIVE" } } },
    { products: { some: { orders: { some: { tenantId, status: "PAID" } } } } },
  ],
});


export async function listCatalogue({ tenantId, withPrivate, search, cursor, limit }: ListOptions) {
  const { items, nextCursor } = await findPage({
    cursor,
    limit,
    sortBy: "createdAt",
    find: ({ where, ...page }) =>
      prisma.plugin.findMany({
        ...page,
        where: {
          AND: [
            where,
            withPrivate ? visibleTo(tenantId) : { visibility: "PUBLIC" },
            search ? { OR: [{ name: { contains: search } }, { summary: { contains: search } }] } : {},
          ],
        },
        select: select(tenantId),
      }),
  });
  return { entries: items.map((row) => toEntry(row, tenantId)), nextCursor };
}

export const hasPaidFor = async (pluginId: string, tenantId: string) =>
  (await prisma.order.count({ where: { tenantId, status: "PAID", product: { pluginId } } })) > 0;

async function findEntry(pluginId: string, tenantId: string) {
  const row = await prisma.plugin.findFirst({ where: { AND: [{ id: pluginId }, visibleTo(tenantId)] }, select: select(tenantId) });
  if (!row) {
    throw notFound("Plugin not found");
  }
  return toEntry(row, tenantId);
}

const inUse = () => conflict("Another plugin has this name.");

async function requirePublisher(tenantId: string | null | undefined) {
  if (tenantId) {
    await findOrganization(tenantId);
  }
}

export async function addPlugin(actor: Actor, plugin: z.output<typeof pluginSchema>) {
  const slug = slugify(plugin.name).slice(0, 191);
  if (!slug || (await prisma.plugin.count({ where: { slug } })) > 0) {
    throw inUse();
  }
  await requirePublisher(plugin.publisherTenantId);
  return prisma.$transaction(async (tx) => {
    const { id } = await tx.plugin.create({ data: { ...plugin, slug, createdById: actor.id }, select: { id: true } });
    await tx.auditLog.create({ data: { userId: actor.id, action: "plugin:add", targetId: id, meta: { slug } } });
    return { id, slug };
  });
}

export async function updatePlugin(actor: Actor, id: string, changes: z.output<typeof pluginUpdateSchema>) {
  await requirePublisher(changes.publisherTenantId);
  return prisma.$transaction(async (tx) => {
    const { slug } = await tx.plugin.update({ where: { id }, data: changes, select: { slug: true } });
    await tx.auditLog.create({ data: { userId: actor.id, action: "plugin:update", targetId: id, meta: { fields: Object.keys(changes) } } });
    return { id, slug };
  });
}

/** Notes that an organization uses a plugin. The plugin itself runs on the server of its author. */
export async function installPlugin(actor: Actor, pluginId: string, tenantId: string) {
  const { canInstall } = await findEntry(pluginId, tenantId);
  if (!canInstall) {
    throw new HttpError(402, "payment_required", "This plugin has to be bought first.");
  }
  await prisma.$transaction([
    prisma.pluginInstall.upsert({
      where: { pluginId_tenantId: { pluginId, tenantId } },
      create: { pluginId, tenantId, installedById: actor.id },
      update: { status: "ACTIVE", installedById: actor.id },
    }),
    prisma.auditLog.create({ data: { userId: actor.id, action: "plugin:install", targetId: pluginId, meta: { tenantId } } }),
  ]);
}

export async function uninstallPlugin(actor: Actor, pluginId: string, tenantId: string) {
  const { count } = await prisma.pluginInstall.updateMany({ where: { pluginId, tenantId, status: "ACTIVE" }, data: { status: "DISABLED" } });
  if (count === 0) {
    throw notFound("This plugin is not installed.");
  }
  await prisma.auditLog.create({ data: { userId: actor.id, action: "plugin:uninstall", targetId: pluginId, meta: { tenantId } } });
}

/** Sets a price, or makes a plugin free. Old orders keep the product they were for. */
export async function setPrice(actor: Actor, pluginId: string, price: Price | null) {
  if (!can(actor, "marketplace:manage")) {
    throw forbidden();
  }
  await prisma.$transaction(async (tx) => {
    // The row is locked first, so that two changes at once cannot leave two prices.
    await tx.plugin.updateMany({ where: { id: pluginId }, data: { updatedAt: new Date() } });
    const plugin = await tx.plugin.findUnique({ where: { id: pluginId }, select: { publisherTenantId: true } });
    if (!plugin) {
      throw notFound("Plugin not found");
    }
    await tx.product.updateMany({ where: { pluginId, active: true }, data: { active: false } });
    if (price) {
      await tx.product.create({
        data: { type: "PLUGIN", pluginId, priceCents: price.cents, currency: price.currency, beneficiaryTenantId: plugin.publisherTenantId },
      });
    }
    await tx.auditLog.create({ data: { userId: actor.id, action: "plugin:price", targetId: pluginId, meta: price ?? {} } });
  });
}

/** Removes a plugin for everybody. What was sold has to stay, because orders refer to it. */
export async function deletePlugin(actor: Actor, pluginId: string) {
  await prisma.$transaction(async (tx) => {
    const plugin = await tx.plugin.findUnique({ where: { id: pluginId }, select: { slug: true, _count: { select: { products: { where: { orders: { some: {} } } } } } } });
    if (!plugin) {
      throw notFound("Plugin not found");
    }
    if (plugin._count.products > 0) {
      throw conflict("This plugin was sold, so its orders need it. Make it private instead.");
    }
    const ofPlugin = { where: { pluginId } };
    await tx.product.deleteMany(ofPlugin);
    await tx.extensionUsage.deleteMany({ where: { extension: { pluginId } } });
    await tx.extension.deleteMany(ofPlugin);
    await tx.pluginInstall.deleteMany(ofPlugin);
    await tx.pluginSubmission.updateMany({ ...ofPlugin, data: { pluginId: null } });
    await tx.plugin.delete({ where: { id: pluginId } });
    await tx.auditLog.create({ data: { userId: actor.id, action: "plugin:delete", targetId: pluginId, meta: { slug: plugin.slug } } });
  });
}
