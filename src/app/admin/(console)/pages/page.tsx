import type { Metadata } from "next";
import Link from "next/link";

import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { buttonVariants } from "@/components/ui/button";
import { LocalTime } from "@/components/ui/local-time";
import { StatusBadge } from "@/components/workflow/status";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { isDatabaseEnabled, prisma } from "@/lib/prisma";
import { can } from "@/lib/rbac";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = buildMetadata({
  title: "Pages",
  description: "Manage static pages for your site.",
});

export default async function PagesPage() {
  const { user } = await requirePageAccess("page:view");
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="Pages unavailable" />;
  }

  const pages = await prisma.page.findMany({
    orderBy: { title: "asc" },
    select: { id: true, title: true, slug: true, status: true, publishedAt: true, updatedAt: true },
  });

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
      {pages.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-8 text-center text-muted-foreground">
          No pages yet. An About page is a good first one.
        </p>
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
    </div>
  );
}
