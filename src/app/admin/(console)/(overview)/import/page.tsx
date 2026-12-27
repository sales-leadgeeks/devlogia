import type { Metadata } from "next";
import Link from "next/link";

import { Section } from "@/components/account/Section";
import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { ImportStatusBadge } from "@/components/admin/import/ImportStatusBadge";
import { ImportUpload } from "@/components/admin/import/ImportUpload";
import { PageHeader } from "@/components/admin/PageHeader";
import { buttonVariants } from "@/components/ui/button";
import { LocalTime } from "@/components/ui/local-time";
import { listImports } from "@/lib/admin/imports";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { SOURCE_NAMES } from "@/lib/import/types";
import { isDatabaseEnabled } from "@/lib/prisma";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = buildMetadata({ title: "Import and export" });

export default async function ImportPage() {
  await requirePageAccess("content:import");
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="Import unavailable" />;
  }
  const imports = await listImports();

  return (
    <div className="space-y-8">
      <PageHeader title="Import and export" />
      <div>
        <Section title="Import" description="Bring posts and pages from another site. You see what is in the file before anything is created.">
          <ImportUpload />
        </Section>
        {imports.length > 0 ? (
          <Section title="Earlier imports" description="What was created, and what needs a look.">
            <ul className="divide-y divide-border rounded-xl border border-border">
              {imports.map(({ id, fileName, source, status, createdAt, counts }) => (
                <li key={id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                  <div className="min-w-0">
                    <Link href={`/admin/import/${id}`} className="break-all font-medium underline underline-offset-4">
                      {fileName}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {SOURCE_NAMES[source]}, <LocalTime value={createdAt} />, {counts.DONE} created
                      {counts.FAILED > 0 ? `, ${counts.FAILED} failed` : ""}
                    </p>
                  </div>
                  <ImportStatusBadge status={status} />
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
        <Section title="Export" description="Take everything with you, or keep a copy.">
          <p className="text-sm leading-6">
            The archive holds one Markdown file per post, page and translation, and the comments, series and authors as JSON. It
            contains the email addresses of authors and commenters, so keep it safe.
          </p>
          <div className="flex flex-wrap gap-3">
            <a href="/api/admin/export?format=zip&media=1" download className={buttonVariants()}>
              Download with pictures
            </a>
            <a href="/api/admin/export?format=zip" download className={buttonVariants({ variant: "outline" })}>
              Download texts only
            </a>
          </div>
          <p className="text-xs leading-5 text-muted-foreground">
            This is not a backup of the database: accounts, settings and statistics are not part of it.
          </p>
        </Section>
      </div>
    </div>
  );
}
