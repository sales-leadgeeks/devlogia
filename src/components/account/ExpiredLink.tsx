import type { AccountTokenType } from "@prisma/client";
import Link from "next/link";

import { AuthCard } from "@/components/account/AuthCard";
import { buttonVariants } from "@/components/ui/button";

const NEXT_STEP: Record<AccountTokenType, { readonly text: string; readonly href: string; readonly label: string }> = {
  PASSWORD_RESET: {
    text: "Reset links work once, for 30 minutes.",
    href: "/admin/forgot-password",
    label: "Send a new link",
  },
  INVITE: {
    text: "Invites work once, for seven days. Ask the person who invited you for a new one. If you accepted it already, sign in.",
    href: "/admin/login",
    label: "Sign in",
  },
  EMAIL_VERIFICATION: {
    text: "Confirmation links work once, for 24 hours. You can send a new one from your account page.",
    href: "/admin/account",
    label: "Go to your account",
  },
};

export function ExpiredLink({ purpose }: { readonly purpose: AccountTokenType }) {
  const { text, href, label } = NEXT_STEP[purpose];
  return (
    <AuthCard title="This link does not work any more" description={text}>
      <Link href={href} className={buttonVariants()}>
        {label}
      </Link>
    </AuthCard>
  );
}
