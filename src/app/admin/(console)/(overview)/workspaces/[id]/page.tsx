import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { PageHeader } from "@/components/admin/PageHeader";
import { WorkspaceMembers } from "@/components/admin/workspaces/WorkspaceMembers";
import { WorkspaceSettings } from "@/components/admin/workspaces/WorkspaceSettings";
import { accountLabel } from "@/lib/account/personal-data";
import { HttpError } from "@/lib/api/errors";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { isDatabaseEnabled } from "@/lib/prisma";
import { buildMetadata } from "@/lib/seo";
import { canManageWorkspace, getWorkspace } from "@/lib/workspaces";

export const metadata: Metadata = buildMetadata({ title: "Workspace" });

export default async function WorkspacePage({ params }: { readonly params: Promise<{ id: string }> }) {
  const { user } = await requirePageAccess("workspace:view");
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="Workspace unavailable" />;
  }
  const workspace = await getWorkspace(user, (await params).id).catch((error: unknown) => {
    if (error instanceof HttpError && error.status === 404) {
      notFound();
    }
    throw error;
  });
  const canManage = canManageWorkspace(user, workspace);

  return (
    <div className="space-y-8">
      <PageHeader title={workspace.name}>
        <Link href="/admin/workspaces" className="underline underline-offset-4">
          All workspaces
        </Link>
      </PageHeader>
      <WorkspaceMembers
        workspaceId={workspace.id}
        currentUserId={user.id}
        canManage={canManage}
        members={workspace.members.map(({ role, user: member }) => ({ userId: member.id, name: member.name, email: accountLabel(member)!, role }))}
      />
      {canManage ? <WorkspaceSettings id={workspace.id} name={workspace.name} /> : null}
    </div>
  );
}
