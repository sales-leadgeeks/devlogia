import type { Metadata } from "next";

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
      <header className="space-y-2">
        <h1 className="text-lg font-semibold">Federation insights</h1>
        <p className="text-sm text-muted-foreground">
          Track cross-tenant recommendation health, latency, and trending topics with near real-time telemetry.
        </p>
      </header>
      <FederationDashboard />
    </div>
  );
}
