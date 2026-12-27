import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { RangeTabs } from "@/components/admin/analytics/RangeTabs";
import { StatTiles } from "@/components/admin/analytics/StatTiles";
import { PageHeader } from "@/components/admin/PageHeader";
import { BarList } from "@/components/charts/BarList";
import { TimeChart } from "@/components/charts/TimeChart";
import { buttonVariants } from "@/components/ui/button";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { isDatabaseEnabled, prisma } from "@/lib/prisma";
import { can } from "@/lib/rbac";
import { buildMetadata } from "@/lib/seo";
import { postReport } from "@/lib/statistics/report";
import { rangeSchema } from "@/lib/validations/statistics";

export const metadata: Metadata = buildMetadata({ title: "Post statistics" });

type PageProps = { readonly params: Promise<{ id: string }>; readonly searchParams: Promise<{ days?: string | string[] }> };

const number = new Intl.NumberFormat("en");
const percent = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 0 });

/** Whoever may see a post in the console may see how it is read, so writers see their own. */
export default async function PostStatisticsPage({ params, searchParams }: PageProps) {
  const { user } = await requirePageAccess("post:view");
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="Statistics unavailable" />;
  }
  const { id } = await params;
  const post = await prisma.post.findUnique({ where: { id }, select: { title: true, slug: true, authorId: true } });
  if (!post || !can(user, "post:view", post)) {
    notFound();
  }
  const days = rangeSchema.parse((await searchParams).days);
  const { totals, byDay, depth, referrers, allViews } = await postReport(id, days);

  return (
    <div className="space-y-8">
      <PageHeader
        title={post.title}
        actions={
          <Link href={`/admin/posts/${id}`} className={buttonVariants({ variant: "outline" })}>
            Edit post
          </Link>
        }
      >
        {number.format(allViews)} {allViews === 1 ? "view" : "views"} in total
      </PageHeader>
      <RangeTabs path={`/admin/analytics/posts/${id}`} current={days} />
      <StatTiles totals={totals} />
      <div className="rounded-xl border border-border bg-card p-5">
        <TimeChart title="Views per day" unit="view" points={byDay.map(({ day, views }) => ({ day, value: views }))} />
      </div>
      <div className="grid gap-8 lg:grid-cols-2">
        <section aria-labelledby="depth" className="min-w-0 space-y-4">
          <h2 id="depth" className="text-lg font-semibold">
            How far people read
          </h2>
          <BarList
            max={1}
            emptyText=""
            rows={depth.map(({ percent: part, share }) => ({ key: String(part), label: `At least ${part}% of the article`, value: share, text: percent.format(share) }))}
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
    </div>
  );
}
