import type { Metadata } from "next";
import Link from "next/link";

import { Breadcrumbs } from "@/components/blog/breadcrumbs";
import { ListHeader } from "@/components/blog/list-header";
import { seriesHref } from "@/lib/blog/links";
import { listSeries } from "@/lib/blog/queries";
import { buildMetadata, siteConfig } from "@/lib/seo";

export const revalidate = 300;

export const metadata: Metadata = buildMetadata({
  title: "Series",
  description: "Articles that build on each other, in order.",
  alternates: { canonical: `${siteConfig.url}/blog/series` },
});

export default async function SeriesIndexPage() {
  const series = await listSeries();
  return (
    <div className="space-y-10">
      <Breadcrumbs items={[{ name: "Journal", href: "/blog" }, { name: "Series", href: "/blog/series" }]} />
      <ListHeader eyebrow="Journal" title="Series">
        {series.length > 0 ? "Articles that build on each other, in order." : "No series yet."}
      </ListHeader>
      <ul className="grid gap-6 md:grid-cols-2">
        {series.map((entry) => (
          <li key={entry.slug} className="space-y-2 rounded-2xl border border-border p-6">
            <h2 className="text-xl font-semibold tracking-tight">
              <Link href={seriesHref(entry.slug)} className="hover:text-primary hover:no-underline">
                {entry.title}
              </Link>
            </h2>
            {entry.description ? <p className="text-sm leading-6 text-muted-foreground">{entry.description}</p> : null}
            <p className="text-xs text-muted-foreground">
              {entry.count} {entry.count === 1 ? "part" : "parts"}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
