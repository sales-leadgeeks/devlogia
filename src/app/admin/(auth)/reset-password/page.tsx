import type { Metadata } from "next";

import { AuthCard } from "@/components/account/AuthCard";
import { ExpiredLink } from "@/components/account/ExpiredLink";
import { NewPasswordForm } from "@/components/account/NewPasswordForm";
import { peekAccountToken } from "@/lib/account/tokens";
import { prisma } from "@/lib/prisma";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = {
  ...buildMetadata({ title: "Choose a new password", description: "Set a new password for your account." }),
  robots: { index: false },
  // The address contains the secret of the link.
  referrer: "no-referrer",
};

type LinkPageProps = { searchParams: Promise<{ token?: string | string[] }> };

export default async function ResetPasswordPage({ searchParams }: LinkPageProps) {
  const { token } = await searchParams;
  const link = typeof token === "string" ? await peekAccountToken(prisma, "PASSWORD_RESET", token) : null;
  if (!link || typeof token !== "string") {
    return <ExpiredLink purpose="PASSWORD_RESET" />;
  }

  return (
    <AuthCard title="Choose a new password" description={`For ${link.email}. All your devices are signed out.`}>
      <NewPasswordForm purpose="reset" token={token} email={link.email} />
    </AuthCard>
  );
}
