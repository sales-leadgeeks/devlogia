import type { Metadata } from "next";
import { connection } from "next/server";
import Link from "next/link";

import { AuthCard } from "@/components/account/AuthCard";
import { ForgotPasswordForm } from "@/components/account/ForgotPasswordForm";
import { isEmailEnabled } from "@/lib/email";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = {
  ...buildMetadata({ title: "Reset your password", description: "Get a link to choose a new password." }),
  robots: { index: false },
};

export default async function ForgotPasswordPage() {
  // Whether email works is known at run time, not when the image was built.
  await connection();
  return (
    <AuthCard title="Reset your password" description="Enter your email address to get a link for a new password.">
      {isEmailEnabled() ? (
        <ForgotPasswordForm />
      ) : (
        <p className="text-sm">This site cannot send email. Ask an administrator for a reset link.</p>
      )}
      <p className="text-sm">
        <Link href="/admin/login" className="text-muted-foreground underline underline-offset-4 hover:text-foreground">
          Back to sign in
        </Link>
      </p>
    </AuthCard>
  );
}
