import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/admin/PageHeader";
import { RevenueDashboard } from "@/components/admin/RevenueDashboard";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { billingFrontendEnabled } from "@/lib/features";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = buildMetadata({
  title: "Marketplace revenue",
  description: "Track Devlogia marketplace GMV, platform fees, and payouts.",
});

export default async function MarketplaceRevenuePage() {
  if (!billingFrontendEnabled) {
    notFound();
  }

  await requirePageAccess("billing:view");

  return (
    <div className="space-y-8">
      <PageHeader title="Marketplace revenue">
        Review orders, revenue split, and payouts across all plugins and extensions.
      </PageHeader>
      <RevenueDashboard />
    </div>
  );
}
