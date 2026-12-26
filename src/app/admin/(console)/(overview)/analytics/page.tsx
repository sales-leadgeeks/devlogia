import type { Metadata } from "next";

import { PageHeader } from "@/components/admin/PageHeader";
import { AnalyticsDashboard } from "@/components/admin/AnalyticsDashboard";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = buildMetadata({
  title: "Analytics",
  description: "Monitor Devlogia performance metrics in real-time.",
});

export default async function AnalyticsPage() {
  await requirePageAccess("analytics:view");

  return (
    <div className="space-y-8">
      <PageHeader title="Analytics overview">
        Track post engagement, user activity, and trending tags with 30-second refreshes.
      </PageHeader>
      <AnalyticsDashboard />
    </div>
  );
}
