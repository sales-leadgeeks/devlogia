import type { Metadata } from "next";
import Link from "next/link";

import { PageHeader } from "@/components/admin/PageHeader";
import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { CursorNav, EmptyList, FilterTabs, ListSearch } from "@/components/admin/list-controls";
import { LocalTime } from "@/components/ui/local-time";
import { AUDIT_AREAS, listAuditLog, type AuditArea, type AuditEntry } from "@/lib/admin/audit";
import { readListParams, type ListSearchParams } from "@/lib/admin/list-params";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { isDatabaseEnabled } from "@/lib/prisma";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = buildMetadata({ title: "Audit trail", description: "Who changed what, and when." });

const PAGE_SIZE = 50;
const AREAS = Object.keys(AUDIT_AREAS) as AuditArea[];

/** "post:submit_review" becomes "Post, submit review". */
function describe(action: string) {
  const [area, verb = ""] = action.split(":");
  const words = (text: string) => text.replaceAll("_", " ");
  return `${words(area).replace(/^./, (letter) => letter.toUpperCase())}, ${words(verb)}`;
}

function Target({ entry }: { readonly entry: AuditEntry }) {
  const kind = /^(post|page):/.exec(entry.action)?.[1];
  if (!entry.targetId) {
    return null;
  }
  return kind && !entry.action.endsWith(":delete") ? (
    <Link href={`/admin/${kind}s/${entry.targetId}`} className="break-all underline underline-offset-4">
      {entry.targetId}
    </Link>
  ) : (
    <span className="break-all">{entry.targetId}</span>
  );
}

export default async function AuditPage({ searchParams }: { readonly searchParams: ListSearchParams }) {
  await requirePageAccess("audit:view");
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="Audit trail unavailable" />;
  }

  const { search, cursor, readChoice, href } = await readListParams(searchParams, "/admin/audit");
  const area = readChoice("area", AREAS);
  const { entries, nextCursor } = await listAuditLog({ area, search, cursor, limit: PAGE_SIZE });

  return (
    <div className="space-y-6">
      <PageHeader title="Audit trail">Who changed what, and when. Nobody can edit these entries.</PageHeader>
      <FilterTabs
        label="Filter by area"
        tabs={[
          { href: href({}), label: "All", isCurrent: !area },
          ...AREAS.map((value) => ({
            href: href({ area: value }),
            label: AUDIT_AREAS[value],
            isCurrent: area === value,
          })),
        ]}
      />
      <ListSearch
        label="Search the audit trail"
        placeholder="Email of a person, or an ID"
        query={search}
        keep={{ area }}
      />
      {entries.length === 0 ? (
        <EmptyList>{search || area ? "No entry matches." : "No entries yet."}</EmptyList>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {entries.map((entry) => (
            <li
              key={entry.id}
              className="grid gap-x-6 gap-y-1 px-4 py-3 lg:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto]"
            >
              <p className="font-medium">{describe(entry.action)}</p>
              <div className="min-w-0 space-y-1 text-xs text-muted-foreground">
                <p>
                  {entry.actor ?? "The system"} {entry.targetId ? "· " : null}
                  <Target entry={entry} />
                </p>
                {entry.meta ? (
                  <details>
                    <summary className="w-fit cursor-pointer">Details</summary>
                    <pre className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-muted p-3">
                      {JSON.stringify(entry.meta, null, 2)}
                    </pre>
                  </details>
                ) : null}
              </div>
              <LocalTime value={entry.createdAt} className="text-xs text-muted-foreground" />
            </li>
          ))}
        </ul>
      )}
      <CursorNav cursor={cursor} nextCursor={nextCursor} href={(page) => href({ area, ...page })} />
    </div>
  );
}
