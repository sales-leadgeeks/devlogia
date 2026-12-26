import type { Metadata } from "next";
import Link from "next/link";

import { Breadcrumbs } from "@/components/blog/breadcrumbs";
import { ListHeader } from "@/components/blog/list-header";
import { getTranslator } from "@/i18n/server";
import { seriesHref } from "@/lib/blog/links";
import { listSeries } from "@/lib/blog/queries";
import { buildAlternates, buildMetadata } from "@/lib/seo";

export const revalidate = 300;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslator();
  return buildMetadata({ title: t("blog.series"), description: t("blog.seriesIntro"), alternates: buildAlternates("/blog/series", t.locale) });
}

export default async function SeriesIndexPage() {
  const t = await getTranslator();
  const series = await listSeries();
  return (
    <div className="space-y-10">
      <Breadcrumbs t={t} items={[{ name: t("blog.name"), path: "/blog" }, { name: t("blog.series"), path: "/blog/series" }]} />
      <ListHeader eyebrow={t("blog.name")} title={t("blog.series")}>
        {t(series.length > 0 ? "blog.seriesIntro" : "blog.noSeries")}
      </ListHeader>
      <ul className="grid gap-6 md:grid-cols-2">
        {series.map((entry) => (
          <li key={entry.slug} className="space-y-2 rounded-2xl border border-border p-6">
            <h2 className="text-xl font-semibold tracking-tight">
              <Link href={t.href(seriesHref(entry.slug))} className="hover:text-primary hover:no-underline">
                {entry.title}
              </Link>
            </h2>
            {entry.description ? <p className="text-sm leading-6 text-muted-foreground">{entry.description}</p> : null}
            <p className="text-xs text-muted-foreground">{t.count("blog.parts", entry.count)}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
