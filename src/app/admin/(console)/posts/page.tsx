import type { Metadata } from "next";
import Link from "next/link";

import { BulkPostManager } from "@/components/admin/BulkPostManager";
import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { CursorNav, FilterTabs, ListSearch } from "@/components/admin/list-controls";
import { buttonVariants } from "@/components/ui/button";
import { POST_STATUSES, STATUS_COPY } from "@/components/workflow/status";
import { readListParams, type ListSearchParams } from "@/lib/admin/list-params";
import { listPosts } from "@/lib/admin/posts";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { isDatabaseEnabled } from "@/lib/prisma";
import { can } from "@/lib/rbac";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = buildMetadata({ title: "Posts", description: "Manage blog posts and drafts." });

const PAGE_SIZE = 20;

export default async function PostsPage({ searchParams }: { readonly searchParams: ListSearchParams }) {
  const { user, scope } = await requirePageAccess("post:view");
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="Posts unavailable" />;
  }

  const { search, cursor, readChoice, href } = await readListParams(searchParams, "/admin/posts");
  const status = readChoice("status", POST_STATUSES);
  const { posts, nextCursor } = await listPosts({
    status,
    search,
    authorId: scope === "own" ? user.id : undefined,
    cursor,
    limit: PAGE_SIZE,
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Posts</h1>
          <p className="text-sm text-muted-foreground">
            {scope === "own" ? "Everything you have written." : "Draft, schedule, and publish posts from a single view."}
          </p>
        </div>
        {can(user, "post:create") ? (
          <Link href="/admin/posts/new" className={buttonVariants()}>
            New post
          </Link>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <FilterTabs
          tabs={[
            { href: href({}), label: "All", isCurrent: !status },
            ...POST_STATUSES.map((value) => ({
              href: href({ status: value }),
              label: STATUS_COPY[value].label,
              isCurrent: status === value,
            })),
          ]}
        />
        <ListSearch label="Search posts" placeholder="Title or address" query={search} keep={{ status }} />
      </div>
      <BulkPostManager
        user={{ id: user.id, role: user.role }}
        posts={posts.map((post) => ({ ...post, updatedAt: post.updatedAt.toISOString() }))}
      />
      <CursorNav cursor={cursor} nextCursor={nextCursor} href={(page) => href({ status, ...page })} />
    </div>
  );
}
