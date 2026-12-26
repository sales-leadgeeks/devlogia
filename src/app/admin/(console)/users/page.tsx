import type { Metadata } from "next";

import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { UserRoleManager } from "@/components/admin/UserRoleManager";
import { listInvites } from "@/lib/account/invites";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { isDatabaseEnabled, prisma } from "@/lib/prisma";
import { assignableRoles, can } from "@/lib/rbac";
import { buildMetadata } from "@/lib/seo";
import { adminUserSelect, toAdminUser } from "@/lib/users/admin";

export const metadata: Metadata = buildMetadata({
  title: "User management",
  description: "Manage team roles and permissions for Devlogia.",
});

export default async function UsersPage() {
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="Users unavailable" />;
  }
  const { user } = await requirePageAccess("user:list");
  const [users, invites] = await Promise.all([
    prisma.user.findMany({ orderBy: { email: "asc" }, select: adminUserSelect }),
    listInvites(),
  ]);

  return (
    <div className="space-y-8">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Team roles</h1>
        <p className="text-sm text-muted-foreground">Who can work on this site, and what they may do.</p>
      </header>
      <UserRoleManager
        currentUserId={user.id}
        assignableRoles={assignableRoles(user.role)}
        canDelete={can(user, "user:delete")}
        users={users.map(toAdminUser)}
        invites={invites}
      />
    </div>
  );
}
