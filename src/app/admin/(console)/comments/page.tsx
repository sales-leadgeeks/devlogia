import type { CommentStatus } from "@prisma/client";
import type { Metadata } from "next";

import { CommentsManager } from "@/components/admin/CommentsManager";
import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { CursorNav, EmptyList, FilterTabs, ListSearch } from "@/components/admin/list-controls";
import { readListParams, type ListSearchParams } from "@/lib/admin/list-params";
import { listComments } from "@/lib/admin/comments";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { isDatabaseEnabled } from "@/lib/prisma";
import { can } from "@/lib/rbac";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = buildMetadata({
  title: "Comments Moderation",
  description: "Review, approve, and moderate reader comments.",
});

type CommentsPageProps = { readonly searchParams: ListSearchParams };

const EMPTY: Record<CommentStatus | "ALL", string> = {
  PENDING: "Nothing is waiting. New comments appear here first.",
  APPROVED: "No approved comments yet.",
  SPAM: "No spam. Comments that look like it end up here instead of in the queue.",
  ALL: "No comments yet.",
};

export default async function CommentsPage({ searchParams }: CommentsPageProps) {
  const { user, scope } = await requirePageAccess("comment:view");
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="Comments unavailable" />;
  }

  const { search, cursor, readChoice, href } = await readListParams(searchParams, "/admin/comments");
  const view = readChoice("status", ["PENDING", "APPROVED", "SPAM", "ALL"]) ?? "PENDING";
  const { comments, nextCursor, counts } = await listComments({
    status: view === "ALL" ? undefined : view,
    search: search || undefined,
    authorId: scope === "own" ? user.id : undefined,
    cursor,
    limit: 25,
  });
  const tabs = [
    { view: "PENDING", label: "Pending", count: counts.PENDING },
    { view: "APPROVED", label: "Approved", count: counts.APPROVED },
    { view: "SPAM", label: "Spam", count: counts.SPAM },
    { view: "ALL", label: "All", count: counts.PENDING + counts.APPROVED + counts.SPAM },
  ] as const;

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Comments moderation</h1>
        <p className="text-sm text-muted-foreground">
          {scope === "own" ? "The discussion on your posts." : "What readers write, before others can see it."}
        </p>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <FilterTabs tabs={tabs.map((tab) => ({ ...tab, href: href({ status: tab.view }), isCurrent: view === tab.view }))} />
        <ListSearch label="Search comments" placeholder="Name, email, text or post" query={search} keep={{ status: view }} />
      </div>

      {comments.length > 0 ? (
        <CommentsManager comments={comments} canDelete={can(user, "comment:delete")} />
      ) : (
        <EmptyList>{search ? "No comment matches your search." : EMPTY[view]}</EmptyList>
      )}

      <CursorNav cursor={cursor} nextCursor={nextCursor} href={(page) => href({ status: view, ...page })} />
    </div>
  );
}
