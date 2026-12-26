import type { Metadata } from "next";

import { PageHeader } from "@/components/admin/PageHeader";
import { FederationDashboard } from "@/components/admin/FederationDashboard";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = buildMetadata({
  title: "Federation",
  description: "Monitor global recommendation performance across Devlogia tenants.",
});

export default async function FederationPage() {
  await requirePageAccess("federation:view");

  return (
    <div className="space-y-8">
      <PageHeader title="Federation insights">
        Track cross-tenant recommendation health, latency, and trending topics with near real-time telemetry.
      </PageHeader>
      <FederationDashboard />
    </div>
  );
}
