import type { Metadata } from "next";

import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { CursorNav, EmptyList, FilterTabs, ListSearch } from "@/components/admin/list-controls";
import { PageHeader } from "@/components/admin/PageHeader";
import { AddPluginButton } from "@/components/admin/plugins/PluginDialog";
import { PluginActions } from "@/components/admin/plugins/PluginActions";
import { Badge } from "@/components/ui/badge";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { billingConfig } from "@/lib/billing/config";
import { formatMoney } from "@/lib/billing/money";
import { listOrganizations } from "@/lib/organizations";
import { isSelling, listCatalogue } from "@/lib/plugins/catalogue";
import { isDatabaseEnabled } from "@/lib/prisma";
import { can } from "@/lib/rbac";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = buildMetadata({ title: "Plugins", description: "The catalogue of plugins, and which ones are in use." });

type PageProps = { readonly searchParams: Promise<{ q?: string; cursor?: string; organization?: string; bought?: string }> };

export default async function PluginsPage({ searchParams }: PageProps) {
  const { user } = await requirePageAccess("marketplace:view");
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="Plugins unavailable" />;
  }
  const { q = "", cursor, organization, bought } = await searchParams;
  const organizations = await listOrganizations();
  const current = organizations.find(({ id }) => id === organization) ?? organizations[0];
  const { entries, nextCursor } = await listCatalogue({ tenantId: current.id, withPrivate: true, search: q || undefined, cursor, limit: 20 });
  const purchase = entries.find(({ id }) => id === bought);
  const canSell = isSelling();
  const canManage = can(user, "marketplace:manage");
  const options = organizations.map(({ id, name }) => ({ id, name }));
  const href = (filters: Record<string, string>) =>
    `/admin/plugins?${new URLSearchParams({ ...(organization ? { organization } : {}), ...(q ? { q } : {}), ...filters })}`;

  return (
    <div className="space-y-8">
      <PageHeader title="Plugins" actions={
          <>
            <ListSearch label="Search plugins" placeholder="Name" query={q} keep={{ organization: organization ?? null }} />
            {canManage ? <AddPluginButton organizations={options} /> : null}
          </>
        }>
        Plugins run on the servers of their authors and work with this site through its API and webhooks. Here you keep track of the ones you use.
      </PageHeader>
      {canSell && billingConfig()?.isTest ? (
        <p className="rounded-xl border border-amber-500/50 bg-amber-500/10 p-4 text-sm">Payments run in test mode. No money moves.</p>
      ) : null}
      {purchase ? (
        <p role="status" className="rounded-xl border border-border bg-muted/40 p-4 text-sm">
          {purchase.isInstalled
            ? `Thank you. ${purchase.name} is paid and installed.`
            : `Thank you. Stripe is confirming the payment for ${purchase.name}. Reload this page in a moment.`}
        </p>
      ) : null}
      {organizations.length > 1 ? (
        <FilterTabs
          label="Organization"
          tabs={organizations.map(({ id, name }) => ({ href: `/admin/plugins?${new URLSearchParams({ organization: id })}`, label: name, isCurrent: id === current.id }))}
        />
      ) : null}
      {entries.length === 0 ? (
        <EmptyList>{q ? "No plugin matches this." : "The catalogue is empty. Add the plugins you use. Approved submissions from the developer portal appear here as well."}</EmptyList>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {entries.map((plugin) => (
            <li key={plugin.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 p-4">
              <div className="min-w-0 max-w-xl space-y-1 text-sm">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{plugin.name}</span>
                  <span className="text-muted-foreground">{plugin.version}</span>
                  {plugin.isInstalled ? <Badge variant="success">In use</Badge> : null}
                  {plugin.visibility === "PRIVATE" ? <Badge>Private</Badge> : null}
                </p>
                {plugin.summary ? <p className="text-muted-foreground">{plugin.summary}</p> : null}
                <p className="flex flex-wrap gap-x-4">
                  <span>{plugin.price ? formatMoney(plugin.price.cents, plugin.price.currency) : "Free"}</span>
                  {plugin.websiteUrl || plugin.repositoryUrl ? (
                    <a href={plugin.websiteUrl ?? plugin.repositoryUrl!} target="_blank" rel="noreferrer" className="underline underline-offset-4">
                      {plugin.websiteUrl ? "Website" : "Source code"}
                    </a>
                  ) : null}
                </p>
              </div>
              {canManage ? <PluginActions plugin={plugin} tenantId={current.id} organizations={options} canSell={canSell} /> : null}
            </li>
          ))}
        </ul>
      )}
      <CursorNav cursor={cursor ?? null} nextCursor={nextCursor} href={href} />
    </div>
  );
}
