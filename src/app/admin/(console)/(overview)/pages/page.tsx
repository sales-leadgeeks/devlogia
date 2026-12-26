import type { Metadata } from "next";
import Link from "next/link";
import { Fragment } from "react";

import { PageHeader } from "@/components/admin/PageHeader";
import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { CursorNav, EmptyList, FilterTabs, ListSearch } from "@/components/admin/list-controls";
import { buttonVariants } from "@/components/ui/button";
import { LocalTime } from "@/components/ui/local-time";
import { POST_STATUSES, STATUS_COPY, StatusBadge } from "@/components/workflow/status";
import { SITE_PAGE_SLUGS } from "@/content/site-pages";
import { readListParams, type ListSearchParams } from "@/lib/admin/list-params";
import { listPages } from "@/lib/admin/pages";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { isDatabaseEnabled, prisma } from "@/lib/prisma";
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
  const [{ pages, nextCursor }, own] = await Promise.all([
    listPages({ status, search, cursor, limit: PAGE_SIZE }),
    prisma.page.findMany({ where: { slug: { in: [...SITE_PAGE_SLUGS] }, status: "PUBLISHED" }, select: { slug: true } }),
  ]);
  const templates = can(user, "page:create") ? SITE_PAGE_SLUGS.filter((slug) => !own.some((page) => page.slug === slug)) : [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pages"
        actions={
          <>
            {can(user, "page:create") ? (
              <Link href="/admin/pages/new" className={buttonVariants()}>
                New page
              </Link>
            ) : null}
          </>
        }
      >
        Standing content such as About.
      </PageHeader>
      {templates.length > 0 ? (
        <p className="rounded-xl border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-sm leading-6">
          Readers see a template at{" "}
          {templates.map((slug, index) => (
            <Fragment key={slug}>
              {index > 0 ? ", " : ""}
              <Link href={`/admin/pages/new?template=${slug}`} className="font-medium underline underline-offset-4">
                /{slug}
              </Link>
            </Fragment>
          ))}
          . Open it here, fill in the marked parts and publish it as your own page.
        </p>
      ) : null}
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
        <EmptyList>
          {search || status ? "No page matches." : "No pages yet. An About page is a good first one."}
        </EmptyList>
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
