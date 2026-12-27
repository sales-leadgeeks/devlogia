import type { Metadata } from "next";

import { PageHeader } from "@/components/admin/PageHeader";
import { ContactSettingsForm } from "@/components/admin/ContactSettingsForm";
import { NewsletterSettingsForm } from "@/components/admin/NewsletterSettingsForm";
import { CommentSettingsForm } from "@/components/admin/CommentSettingsForm";
import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { Section } from "@/components/account/Section";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { isEmailEnabled } from "@/lib/email/transport";
import { isDatabaseEnabled } from "@/lib/prisma";
import { buildMetadata } from "@/lib/seo";
import { readSettings } from "@/lib/settings";

export const metadata: Metadata = buildMetadata({
  title: "Settings",
  description: "Comments, contact form and newsletter.",
});

export default async function SettingsPage() {
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="Settings unavailable" />;
  }
  await requirePageAccess("settings:manage");
  const [comments, contact, newsletter] = await Promise.all([
    readSettings("comments"),
    readSettings("contact"),
    readSettings("newsletter"),
  ]);

  return (
    <div className="space-y-8">
      <PageHeader title="Settings" />
      <div>
        <Section title="Comments" description="Who may comment, and what readers see right away.">
          <CommentSettingsForm initial={comments} />
        </Section>
        <Section title="Contact form" description="Where messages from the contact page go.">
          <ContactSettingsForm initial={contact} isEmailEnabled={isEmailEnabled()} />
        </Section>
        <Section title="Newsletter" description="What subscribers get without anybody pressing a button.">
          <NewsletterSettingsForm initial={newsletter} />
        </Section>
      </div>
    </div>
  );
}
