import type { Metadata } from "next";
import Link from "next/link";

import { Breadcrumbs } from "@/components/blog/breadcrumbs";
import { ListHeader } from "@/components/blog/list-header";
import { getTranslator } from "@/i18n/server";
import { archiveHref } from "@/lib/blog/links";
import { listArchiveMonths } from "@/lib/blog/queries";
import { buildAlternates, buildMetadata } from "@/lib/seo";

export const revalidate = 300;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslator();
  return buildMetadata({ title: t("blog.archive"), description: t("blog.archiveIntro"), alternates: buildAlternates("/blog/archive", t.locale) });
}

export default async function ArchiveIndexPage() {
  const t = await getTranslator();
  const months = await listArchiveMonths();
  const years = [...new Set(months.map(({ year }) => year))];
  return (
    <div className="space-y-10">
      <Breadcrumbs t={t} items={[{ name: t("blog.name"), path: "/blog" }, { name: t("blog.archive"), path: "/blog/archive" }]} />
      <ListHeader eyebrow={t("blog.name")} title={t("blog.archive")}>
        {t(months.length > 0 ? "blog.archiveIntro" : "blog.empty")}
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
                    <Link href={t.href(archiveHref(month))}>{t.month(month.year, month.month)}</Link>{" "}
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
