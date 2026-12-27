import type { Metadata } from "next";

import { AuthCard } from "@/components/account/AuthCard";
import { ExpiredLink } from "@/components/account/ExpiredLink";
import { ConfirmEmailButton } from "@/components/account/ConfirmEmailButton";
import { peekAccountToken } from "@/lib/account/tokens";
import { prisma } from "@/lib/prisma";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = {
  ...buildMetadata({ title: "Confirm your address", description: "Confirm your email address." }),
  robots: { index: false },
  // The address contains the secret of the link.
  referrer: "no-referrer",
};

type LinkPageProps = { searchParams: Promise<{ token?: string | string[] }> };

export default async function VerifyEmailPage({ searchParams }: LinkPageProps) {
  const { token } = await searchParams;
  const link = typeof token === "string" ? await peekAccountToken(prisma, "EMAIL_VERIFICATION", token) : null;
  if (!link || typeof token !== "string") {
    return <ExpiredLink purpose="EMAIL_VERIFICATION" />;
  }

  return (
    <AuthCard title="Confirm your address" description={`Your account will use ${link.email}.`}>
      <ConfirmEmailButton token={token} />
    </AuthCard>
  );
}
