import type { Metadata } from "next";

import { PageHeader } from "@/components/admin/PageHeader";
import { AIPrivacyForm } from "@/components/admin/AIPrivacyForm";
import { CommentSettingsForm } from "@/components/admin/CommentSettingsForm";
import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { Section } from "@/components/account/Section";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { getPrivacyPreferences } from "@/lib/personalization/privacy";
import { isDatabaseEnabled } from "@/lib/prisma";
import { buildMetadata } from "@/lib/seo";
import { readSettings } from "@/lib/settings";

export const metadata: Metadata = buildMetadata({
  title: "Settings",
  description: "Comments, personalization and analytics settings of the site.",
});

export default async function SettingsPage() {
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="Settings unavailable" />;
  }
  const { user } = await requirePageAccess("settings:manage");
  const [preferences, comments] = await Promise.all([getPrivacyPreferences(user.id), readSettings("comments")]);

  return (
    <div className="space-y-8">
      <PageHeader title="Settings" />
      <div>
        <Section title="Comments" description="Who may comment, and what readers see right away.">
          <CommentSettingsForm initial={comments} />
        </Section>
        <Section
          title="AI Privacy"
          description="Configure personalization opt-outs, anonymize telemetry, and export aggregated insights on demand."
        >
          <AIPrivacyForm initial={preferences} />
        </Section>
      </div>
    </div>
  );
}
