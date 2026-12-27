import type { Metadata } from "next";
import Link from "next/link";

import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { RangeTabs } from "@/components/admin/analytics/RangeTabs";
import { formatSeconds, StatTiles } from "@/components/admin/analytics/StatTiles";
import { PageHeader } from "@/components/admin/PageHeader";
import { BarList } from "@/components/charts/BarList";
import { TimeChart } from "@/components/charts/TimeChart";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { isDatabaseEnabled } from "@/lib/prisma";
import { buildMetadata } from "@/lib/seo";
import { siteReport } from "@/lib/statistics/report";
import { rangeSchema } from "@/lib/validations/statistics";

export const metadata: Metadata = buildMetadata({ title: "Analytics", description: "What is read, and where readers come from." });

type PageProps = { readonly searchParams: Promise<{ days?: string | string[] }> };

const number = new Intl.NumberFormat("en");
const percent = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 0 });

export default async function AnalyticsPage({ searchParams }: PageProps) {
  await requirePageAccess("analytics:view");
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="Analytics unavailable" />;
  }
  const days = rangeSchema.parse((await searchParams).days);
  const { totals, previous, hasPrevious, byDay, pages, referrers } = await siteReport(days);
  const exportHref = (kind: string) => `/api/admin/analytics/export?${new URLSearchParams({ kind, days: String(days) })}`;

  return (
    <div className="space-y-8" data-testid="analytics">
      <PageHeader title="Analytics">
        Counted by this site itself, without cookies and without storing who somebody is. People who are signed in are left out.
      </PageHeader>
      <RangeTabs path="/admin/analytics" current={days} />
      <StatTiles totals={totals} previous={hasPrevious ? previous : undefined} />
      <div className="rounded-xl border border-border bg-card p-5">
        <TimeChart title="Page views per day" unit="view" points={byDay.map(({ day, views }) => ({ day, value: views }))} />
      </div>
      <div className="grid gap-8 lg:grid-cols-2">
        <section aria-labelledby="pages" className="min-w-0 space-y-4">
          <h2 id="pages" className="text-lg font-semibold">
            Most read
          </h2>
          <BarList
            emptyText="No visits in this period."
            rows={pages.map(({ path, postId, title, views, finishedRate, averageSeconds }) => ({
              key: path,
              label: title ?? (path === "/" ? "Front page" : path),
              href: postId ? `/admin/analytics/posts/${postId}?days=${days}` : undefined,
              value: views,
              text: number.format(views),
              detail:
                finishedRate === null || averageSeconds === null ? undefined : `${percent.format(finishedRate)} to the end, ${formatSeconds(averageSeconds)}`,
            }))}
          />
        </section>
        <section aria-labelledby="referrers" className="min-w-0 space-y-4">
          <h2 id="referrers" className="text-lg font-semibold">
            Where readers come from
          </h2>
          <BarList
            emptyText="Nobody came from another site in this period, or their browser did not say so."
            rows={referrers.map(({ referrer, views }) => ({ key: referrer, label: referrer, value: views, text: number.format(views) }))}
          />
        </section>
      </div>
      <section aria-labelledby="download" className="space-y-3 border-t border-border pt-6 text-sm">
        <h2 id="download" className="font-semibold">
          Download as CSV
        </h2>
        <p className="flex flex-wrap gap-x-5 gap-y-2">
          {(["pages", "referrers", "days"] as const).map((kind) => (
            <a key={kind} href={exportHref(kind)} download className="underline underline-offset-4">
              {{ pages: "All pages", referrers: "All referrers", days: "Views per day" }[kind]}
            </a>
          ))}
          <Link href="/admin/feedback" className="underline underline-offset-4">
            Notes from readers
          </Link>
        </p>
      </section>
    </div>
  );
}
