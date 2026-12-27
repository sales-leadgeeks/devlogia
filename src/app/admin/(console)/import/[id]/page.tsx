import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { ImportRun } from "@/components/admin/import/ImportRun";
import { EmptyList, FilterTabs } from "@/components/admin/list-controls";
import { PageHeader } from "@/components/admin/PageHeader";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { listImportItems, loadProgress, type ImportItemRow } from "@/lib/admin/imports";
import { HttpError } from "@/lib/api/errors";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { SOURCE_NAMES } from "@/lib/import/types";
import { isDatabaseEnabled } from "@/lib/prisma";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = buildMetadata({ title: "Import" });

type PageProps = {
  readonly params: Promise<{ id: string }>;
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function ItemBadge({ item }: { readonly item: ImportItemRow }) {
  if (item.status === "FAILED") {
    return <Badge variant="danger">Failed</Badge>;
  }
  if (item.isExisting) {
    return <Badge>{item.status === "SKIPPED" ? "Left out" : "Here already"}</Badge>;
  }
  return item.status === "DONE" ? <Badge variant="success">Created</Badge> : <Badge variant="info">New</Badge>;
}

export default async function ImportDetailPage({ params, searchParams }: PageProps) {
  await requirePageAccess("content:import");
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="Import unavailable" />;
  }
  const [{ id }, { show, after }] = await Promise.all([params, searchParams]);
  const progress = await loadProgress(id).catch((error: unknown) => {
    if (error instanceof HttpError && error.status === 404) {
      notFound();
    }
    throw error;
  });
  const isFailedOnly = show === "failed";
  const { items, next } = await listImportItems(id, {
    after: typeof after === "string" && /^\d+$/.test(after) ? Number(after) : -1,
    hasNotes: show === "notes",
    status: isFailedOnly ? "FAILED" : undefined,
  });
  const href = (query: Record<string, string>) => `/admin/import/${id}${Object.keys(query).length > 0 ? `?${new URLSearchParams(query)}` : ""}`;
  const filter = typeof show === "string" ? { show } : undefined;

  return (
    <div className="space-y-6">
      <PageHeader title={progress.fileName}>
        {SOURCE_NAMES[progress.source]}
        {progress.siteUrl ? `, from ${progress.siteUrl}` : ""}
      </PageHeader>
      <ImportRun key={progress.status} initial={progress} />
      <div className="space-y-4">
        <FilterTabs
          label="Filter entries"
          tabs={[
            { href: href({}), label: "Everything", isCurrent: !show },
            { href: href({ show: "notes" }), label: "Needs a look", isCurrent: show === "notes" },
            { href: href({ show: "failed" }), label: "Failed", count: progress.counts.FAILED, isCurrent: isFailedOnly },
          ]}
        />
        {items.length === 0 ? (
          <EmptyList>{show ? "Nothing here. That is good." : "This import has no entries."}</EmptyList>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {items.map((item) => (
              <li key={item.position} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="break-words font-medium">
                    {item.targetId ? (
                      <Link href={`/admin/${item.kind === "POST" ? "posts" : "pages"}/${item.targetId}`} className="underline underline-offset-4">
                        {item.title}
                      </Link>
                    ) : (
                      item.title
                    )}
                  </p>
                  {item.notes.length > 0 ? (
                    <ul className="space-y-0.5 break-words text-xs leading-5 text-muted-foreground">
                      {item.notes.map((note) => (
                        <li key={note}>{note}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
                <div className="flex gap-2">
                  {item.kind === "PAGE" ? <Badge>Page</Badge> : null}
                  <ItemBadge item={item} />
                </div>
              </li>
            ))}
          </ul>
        )}
        {next === null ? null : (
          <Link href={href({ ...filter, after: String(next) })} className={buttonVariants({ variant: "outline", size: "sm" })}>
            Next entries
          </Link>
        )}
      </div>
    </div>
  );
}
