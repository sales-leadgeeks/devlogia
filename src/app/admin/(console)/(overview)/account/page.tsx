import type { Metadata } from "next";

import { PageHeader } from "@/components/admin/PageHeader";
import { AuthorSection } from "@/components/account/AuthorSection";
import { DataSection } from "@/components/account/DataSection";
import { MfaSection } from "@/components/account/MfaSection";
import { PasswordSection } from "@/components/account/PasswordSection";
import { ProfileSection } from "@/components/account/ProfileSection";
import { SessionsSection } from "@/components/account/SessionsSection";
import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { countRecoveryCodes } from "@/lib/account/mfa";
import { describeUserAgent, listSessions } from "@/lib/account/sessions";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { isEmailEnabled } from "@/lib/email";
import { isDatabaseEnabled, prisma } from "@/lib/prisma";
import { can } from "@/lib/rbac";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = buildMetadata({
  title: "Your account",
  description: "Profile, password, two-factor authentication, devices and your data.",
});

export default async function AccountPage() {
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="Account unavailable" />;
  }
  const { user } = await requirePageAccess();
  const [account, sessions, recoveryCodesLeft] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: {
        name: true,
        email: true,
        emailVerifiedAt: true,
        mfaEnabledAt: true,
        slug: true,
        bio: true,
        avatarUrl: true,
        websiteUrl: true,
        _count: { select: { posts: true } },
      },
    }),
    listSessions(user.id),
    countRecoveryCodes(user.id),
  ]);

  return (
    <div className="space-y-8">
      <PageHeader title="Your account" />
      <div>
        <ProfileSection
          name={account.name ?? ""}
          email={account.email}
          isEmailVerified={account.emailVerifiedAt !== null}
          canSendEmail={isEmailEnabled()}
        />
        {can(user, "post:create") ? (
          <AuthorSection
            name={account.name ?? ""}
            profile={{
              slug: account.slug ?? "",
              bio: account.bio ?? "",
              avatarUrl: account.avatarUrl ?? "",
              websiteUrl: account.websiteUrl ?? "",
            }}
          />
        ) : null}
        <PasswordSection email={account.email} />
        <MfaSection isEnabled={account.mfaEnabledAt !== null} recoveryCodesLeft={recoveryCodesLeft} />
        <SessionsSection
          sessions={sessions.map((session) => ({
            id: session.id,
            device: describeUserAgent(session.userAgent),
            ipAddress: session.ipAddress,
            createdAt: session.createdAt.toISOString(),
            lastSeenAt: session.lastSeenAt.toISOString(),
            isCurrent: session.id === user.sessionId,
          }))}
        />
        <DataSection hasMfa={account.mfaEnabledAt !== null} articleCount={account._count.posts} />
      </div>
    </div>
  );
}
