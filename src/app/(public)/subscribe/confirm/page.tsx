import type { Metadata } from "next";

import { ConfirmSubscriptionButton } from "@/components/newsletter/confirm-subscription-button";

export const metadata: Metadata = {
  title: "Confirm your subscription",
  robots: { index: false },
  referrer: "no-referrer",
};

type PageProps = { readonly searchParams: Promise<{ token?: string | string[] }> };

export default async function ConfirmSubscriptionPage({ searchParams }: PageProps) {
  const { token } = await searchParams;
  return (
    <div className="mx-auto max-w-lg space-y-6 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">Confirm your subscription</h1>
      {typeof token === "string" && token ? (
        <ConfirmSubscriptionButton token={token} />
      ) : (
        <p>This link is not complete. Open it from the email again, or copy the whole address.</p>
      )}
    </div>
  );
}
