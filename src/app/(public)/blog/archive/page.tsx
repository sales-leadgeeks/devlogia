import type { Metadata } from "next";
import Link from "next/link";

import { Breadcrumbs } from "@/components/blog/breadcrumbs";
import { ListHeader } from "@/components/blog/list-header";
import { archiveHref, archiveLabel } from "@/lib/blog/links";
import { listArchiveMonths } from "@/lib/blog/queries";
import { buildMetadata, siteConfig } from "@/lib/seo";

export const revalidate = 300;

export const metadata: Metadata = buildMetadata({
  title: "Archive",
  description: "Every article, by month.",
  alternates: { canonical: `${siteConfig.url}/blog/archive` },
});

export default async function ArchiveIndexPage() {
  const months = await listArchiveMonths();
  const years = [...new Set(months.map(({ year }) => year))];
  return (
    <div className="space-y-10">
      <Breadcrumbs items={[{ name: "Journal", href: "/blog" }, { name: "Archive", href: "/blog/archive" }]} />
      <ListHeader eyebrow="Journal" title="Archive">
        {months.length > 0 ? "Every article, by month." : "Nothing has been published yet."}
      </ListHeader>
      <div className="grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
        {years.map((year) => (
          <section key={year} aria-label={String(year)} className="space-y-3">
            <h2 className="text-lg font-semibold">{year}</h2>
            <ul className="space-y-2 text-sm">
              {months
                .filter((month) => month.year === year)
                .map((month) => (
                  <li key={month.month}>
                    <Link href={archiveHref(month)}>{archiveLabel(month)}</Link>{" "}
                    <span className="text-muted-foreground">({month.count})</span>
                  </li>
                ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
