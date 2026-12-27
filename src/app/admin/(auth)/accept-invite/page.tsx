import type { Metadata } from "next";

import { AuthCard } from "@/components/account/AuthCard";
import { ExpiredLink } from "@/components/account/ExpiredLink";
import { NewPasswordForm } from "@/components/account/NewPasswordForm";
import { peekAccountToken } from "@/lib/account/tokens";
import { prisma } from "@/lib/prisma";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = {
  ...buildMetadata({ title: "Accept your invite", description: "Create your account." }),
  robots: { index: false },
  // The address contains the secret of the link.
  referrer: "no-referrer",
};

type LinkPageProps = { searchParams: Promise<{ token?: string | string[] }> };

export default async function AcceptInvitePage({ searchParams }: LinkPageProps) {
  const { token } = await searchParams;
  const link = typeof token === "string" ? await peekAccountToken(prisma, "INVITE", token) : null;
  if (!link || typeof token !== "string") {
    return <ExpiredLink purpose="INVITE" />;
  }

  return (
    <AuthCard title="Create your account" description={`You sign in with ${link.email}.`}>
      <NewPasswordForm purpose="invite" token={token} email={link.email} />
    </AuthCard>
  );
}
