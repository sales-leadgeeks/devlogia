import type { Metadata } from "next";
import Link from "next/link";

import { PageHeader } from "@/components/admin/PageHeader";
import { BulkPostManager } from "@/components/admin/BulkPostManager";
import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { CursorNav, FilterTabs, ListSearch } from "@/components/admin/list-controls";
import { buttonVariants } from "@/components/ui/button";
import { POST_STATUSES, STATUS_COPY } from "@/components/workflow/status";
import { readListParams, type ListSearchParams } from "@/lib/admin/list-params";
import { listPosts } from "@/lib/admin/posts";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { isEmailEnabled } from "@/lib/email/transport";
import { isDatabaseEnabled } from "@/lib/prisma";
import { can } from "@/lib/rbac";
import { buildMetadata } from "@/lib/seo";
import { readSettings } from "@/lib/settings";

export const metadata: Metadata = buildMetadata({ title: "Posts", description: "Manage blog posts and drafts." });

const PAGE_SIZE = 20;

export default async function PostsPage({ searchParams }: { readonly searchParams: ListSearchParams }) {
  const { user, scope } = await requirePageAccess("post:view");
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="Posts unavailable" />;
  }

  const { search, cursor, readChoice, href } = await readListParams(searchParams, "/admin/posts");
  const status = readChoice("status", POST_STATUSES);
  const [{ posts, nextCursor }, { announcePosts }] = await Promise.all([
    listPosts({ status, search, authorId: scope === "own" ? user.id : undefined, cursor, limit: PAGE_SIZE }),
    readSettings("newsletter"),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Posts"
        actions={
          <>
            {can(user, "post:create") ? (
              <Link href="/admin/posts/new" className={buttonVariants()}>
                New post
              </Link>
            ) : null}
          </>
        }
      >
        {scope === "own" ? "Everything you have written." : "Draft, schedule, and publish posts from a single view."}
      </PageHeader>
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
        announces={announcePosts && isEmailEnabled()}
        posts={posts.map((post) => ({ ...post, updatedAt: post.updatedAt.toISOString() }))}
      />
      <CursorNav cursor={cursor} nextCursor={nextCursor} href={(page) => href({ status, ...page })} />
    </div>
  );
}
