import Link from "next/link";
import type { Metadata } from "next";

import { PageHeader } from "@/components/admin/PageHeader";
import { InsightsDashboard } from "@/components/admin/InsightsDashboard";
import { InsightsReportGenerator } from "@/components/admin/InsightsReportGenerator";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = buildMetadata({
  title: "Insights",
  description: "Real-time engagement analytics, AI summaries, and reader sentiment trends.",
});

export default async function InsightsPage() {
  await requirePageAccess("insights:view");

  return (
    <div className="space-y-8">
      <PageHeader title="Reader engagement insights">
        Monitor behavioral analytics, sentiment shifts, and generate weekly AI summaries for your editorial team.
      </PageHeader>
      <nav className="flex gap-4 text-sm">
        <Link href="/admin/insights" className="font-medium text-foreground">
          Overview
        </Link>
        <Link href="/admin/insights/ai" className="text-muted-foreground hover:text-foreground">
          AI predictions
        </Link>
      </nav>
      <InsightsDashboard range={30} />
      <InsightsReportGenerator range={30} />
    </div>
  );
}
