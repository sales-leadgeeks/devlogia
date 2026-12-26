import type { Metadata } from "next";

import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { CursorNav, ListSearch } from "@/components/admin/list-controls";
import { UserRoleManager } from "@/components/admin/UserRoleManager";
import { listInvites } from "@/lib/account/invites";
import { readListParams, type ListSearchParams } from "@/lib/admin/list-params";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { isDatabaseEnabled } from "@/lib/prisma";
import { assignableRoles, can } from "@/lib/rbac";
import { buildMetadata } from "@/lib/seo";
import { listUsers } from "@/lib/users/admin";

export const metadata: Metadata = buildMetadata({
  title: "User management",
  description: "Manage team roles and permissions for Devlogia.",
});

const PAGE_SIZE = 50;

export default async function UsersPage({ searchParams }: { readonly searchParams: ListSearchParams }) {
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="Users unavailable" />;
  }
  const { user } = await requirePageAccess("user:list");
  const { search, cursor, href } = await readListParams(searchParams, "/admin/users");
  const [{ users, nextCursor }, invites] = await Promise.all([listUsers({ search, cursor, limit: PAGE_SIZE }), listInvites()]);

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
        users={users}
        invites={invites}
        search={<ListSearch label="Search members" placeholder="Name or email" query={search} />}
      />
      <CursorNav cursor={cursor} nextCursor={nextCursor} href={href} />
    </div>
  );
}
