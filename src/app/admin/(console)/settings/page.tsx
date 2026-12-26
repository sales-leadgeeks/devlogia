import type { Metadata } from "next";

import { AIPrivacyForm } from "@/components/admin/AIPrivacyForm";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { buildMetadata } from "@/lib/seo";
import { getPrivacyPreferences } from "@/lib/personalization/privacy";

export const metadata: Metadata = buildMetadata({
  title: "AI Privacy",
  description: "Control personalization, analytics anonymization, and insight exports.",
});

export default async function SettingsPage() {
  const { user } = await requirePageAccess("settings:manage");
  const preferences = await getPrivacyPreferences(user.id);

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 className="text-lg font-semibold">AI Privacy</h1>
        <p className="text-sm text-muted-foreground">
          Configure personalization opt-outs, anonymize telemetry, and export aggregated insights on demand.
        </p>
      </header>
      <AIPrivacyForm initial={preferences} />
    </div>
  );
}
