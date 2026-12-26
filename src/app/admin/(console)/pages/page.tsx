import type { Metadata } from "next";
import Link from "next/link";

import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { CursorNav, EmptyList, FilterTabs, ListSearch } from "@/components/admin/list-controls";
import { buttonVariants } from "@/components/ui/button";
import { LocalTime } from "@/components/ui/local-time";
import { POST_STATUSES, STATUS_COPY, StatusBadge } from "@/components/workflow/status";
import { readListParams, type ListSearchParams } from "@/lib/admin/list-params";
import { listPages } from "@/lib/admin/pages";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { isDatabaseEnabled } from "@/lib/prisma";
import { can } from "@/lib/rbac";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = buildMetadata({ title: "Pages", description: "Manage static pages for your site." });

const PAGE_SIZE = 50;

export default async function PagesPage({ searchParams }: { readonly searchParams: ListSearchParams }) {
  const { user } = await requirePageAccess("page:view");
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="Pages unavailable" />;
  }

  const { search, cursor, readChoice, href } = await readListParams(searchParams, "/admin/pages");
  const status = readChoice("status", POST_STATUSES);
  const { pages, nextCursor } = await listPages({ status, search, cursor, limit: PAGE_SIZE });

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Pages</h1>
          <p className="text-sm text-muted-foreground">Standing content such as About and Contact.</p>
        </div>
        {can(user, "page:create") ? (
          <Link href="/admin/pages/new" className={buttonVariants()}>
            New page
          </Link>
        ) : null}
      </header>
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
        <ListSearch label="Search pages" placeholder="Title or address" query={search} keep={{ status }} />
      </div>
      {pages.length === 0 ? (
        <EmptyList>{search || status ? "No page matches." : "No pages yet. An About page is a good first one."}</EmptyList>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {pages.map((page) => (
            <li key={page.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <Link href={`/admin/pages/${page.id}`} className="font-medium hover:underline">
                  {page.title}
                </Link>
                <p className="truncate text-xs text-muted-foreground">
                  /{page.slug} · Changed <LocalTime value={page.updatedAt} format="date" />
                </p>
              </div>
              <div className="flex items-center gap-3 text-xs text-muted-foreground">
                {page.status === "SCHEDULED" && page.publishedAt ? <LocalTime value={page.publishedAt} /> : null}
                <StatusBadge status={page.status} />
              </div>
            </li>
          ))}
        </ul>
      )}
      <CursorNav cursor={cursor} nextCursor={nextCursor} href={(page) => href({ status, ...page })} />
    </div>
  );
}
