import { notFound } from "@/lib/api/errors";
import { prisma } from "@/lib/prisma";
import { siteConfig } from "@/lib/seo";
import { tenantConfig } from "@/lib/tenant";

export type Organization = { readonly id: string; readonly name: string; readonly slug: string; readonly plan: string };
const select = { id: true, name: true, slug: true, plan: true } as const;

/**
 * Workspaces, plugins and orders belong to an organization (the table is called `Tenant`). A site
 * usually has one, which is created when it is needed first.
 */
async function defaultOrganization(): Promise<Organization> {
  const slug = process.env.TENANT_SLUG?.trim() || "default";
  return prisma.tenant.upsert({
    where: { slug },
    create: { slug, name: siteConfig.name, plan: tenantConfig.defaultPlan },
    update: {},
    select,
  });
}

/** Every organization, the oldest first. There is always at least one. */
export async function listOrganizations(): Promise<Organization[]> {
  const organizations = await prisma.tenant.findMany({ orderBy: { createdAt: "asc" }, take: 200, select });
  return organizations.length > 0 ? organizations : [await defaultOrganization()];
}

/** The one that was asked for, or the first. */
export async function findOrganization(id?: string | null): Promise<Organization> {
  if (!id) {
    return (await listOrganizations())[0];
  }
  const organization = await prisma.tenant.findUnique({ where: { id }, select });
  if (!organization) {
    throw notFound("Organization not found");
  }
  return organization;
}
