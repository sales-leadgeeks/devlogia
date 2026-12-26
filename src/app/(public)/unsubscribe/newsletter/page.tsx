import type { Metadata } from "next";

import { SubscriptionPreferences } from "@/components/newsletter/subscription-preferences";
import { findSubscriber } from "@/lib/newsletter/subscribers";
import { isDatabaseEnabled } from "@/lib/prisma";

export const metadata: Metadata = {
  title: "Your subscription",
  robots: { index: false },
  referrer: "no-referrer",
};

type PageProps = { readonly searchParams: Promise<{ token?: string | string[] }> };

export default async function NewsletterPreferencesPage({ searchParams }: PageProps) {
  const { token } = await searchParams;
  const subscriber = typeof token === "string" && isDatabaseEnabled ? await findSubscriber(token) : null;

  return (
    <div className="mx-auto max-w-lg space-y-6 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">Your subscription</h1>
      {subscriber && typeof token === "string" ? (
        <SubscriptionPreferences token={token} {...subscriber} />
      ) : (
        <p>This link is not complete. Open it from the email again, or copy the whole address.</p>
      )}
    </div>
  );
}
