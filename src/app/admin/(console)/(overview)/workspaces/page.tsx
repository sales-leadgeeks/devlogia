import type { Metadata } from "next";
import Link from "next/link";

import { CreateWorkspaceForm } from "@/components/admin/workspaces/CreateWorkspaceForm";
import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { CursorNav, EmptyList, FilterTabs, ListSearch } from "@/components/admin/list-controls";
import { PageHeader } from "@/components/admin/PageHeader";
import { LocalTime } from "@/components/ui/local-time";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { listOrganizations } from "@/lib/organizations";
import { isDatabaseEnabled } from "@/lib/prisma";
import { can } from "@/lib/rbac";
import { buildMetadata } from "@/lib/seo";
import { listWorkspaces } from "@/lib/workspaces";

export const metadata: Metadata = buildMetadata({ title: "Workspaces", description: "Groups of people who work together." });

type PageProps = { readonly searchParams: Promise<{ q?: string; cursor?: string; organization?: string }> };

export default async function WorkspacesPage({ searchParams }: PageProps) {
  const { user } = await requirePageAccess("workspace:view");
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="Workspaces unavailable" />;
  }
  const { q = "", cursor, organization } = await searchParams;
  const canCreate = can(user, "workspace:manage");
  const organizations = canCreate ? await listOrganizations() : [];
  const current = organizations.find(({ id }) => id === organization) ?? organizations[0];
  const { workspaces, nextCursor } = await listWorkspaces(user, { tenantId: organizations.length > 1 ? current?.id : undefined, search: q || undefined, cursor });
  const href = (filters: Record<string, string>) =>
    `/admin/workspaces?${new URLSearchParams({ ...(organization ? { organization } : {}), ...(q ? { q } : {}), ...filters })}`;

  return (
    <div className="space-y-8">
      <PageHeader title="Workspaces" actions={<ListSearch label="Search workspaces" placeholder="Name" query={q} keep={{ organization: organization ?? null }} />}>
        Groups of people who work together. Everybody in one sees who is writing right now.
      </PageHeader>
      {organizations.length > 1 ? (
        <FilterTabs
          label="Organization"
          tabs={organizations.map(({ id, name }) => ({ href: `/admin/workspaces?${new URLSearchParams({ organization: id })}`, label: name, isCurrent: id === current?.id }))}
        />
      ) : null}
      {canCreate && current ? <CreateWorkspaceForm tenantId={current.id} /> : null}
      {workspaces.length === 0 ? (
        <EmptyList>{q ? "No workspace has this name." : canCreate ? "No workspaces yet. Create the first one above." : "You do not belong to a workspace yet. An administrator can add you."}</EmptyList>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {workspaces.map((workspace) => (
            <li key={workspace.id} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 p-4">
              <Link href={`/admin/workspaces/${workspace.id}`} className="font-medium underline-offset-4 hover:underline">
                {workspace.name}
              </Link>
              <p className="text-sm text-muted-foreground">
                {workspace._count.members} {workspace._count.members === 1 ? "member" : "members"}, since <LocalTime value={workspace.createdAt.toISOString()} format="date" />
              </p>
            </li>
          ))}
        </ul>
      )}
      <CursorNav cursor={cursor ?? null} nextCursor={nextCursor} href={href} />
    </div>
  );
}
