import type { Metadata } from "next";

import { SubscriptionPreferences } from "@/components/newsletter/subscription-preferences";
import { getTranslator } from "@/i18n/server";
import { findSubscriber } from "@/lib/newsletter/subscribers";
import { isDatabaseEnabled } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export const generateMetadata = async (): Promise<Metadata> => ({
  title: (await getTranslator())("newsletter.yours"),
  robots: { index: false },
  referrer: "no-referrer",
});

type PageProps = { readonly searchParams: Promise<{ token?: string | string[] }> };

export default async function NewsletterPreferencesPage({ searchParams }: PageProps) {
  const t = await getTranslator();
  const { token } = await searchParams;
  const subscriber = typeof token === "string" && isDatabaseEnabled ? await findSubscriber(token) : null;

  return (
    <div className="mx-auto max-w-lg space-y-6 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">{t("newsletter.yours")}</h1>
      {subscriber && typeof token === "string" ? (
        <SubscriptionPreferences token={token} {...subscriber} />
      ) : (
        <p>{t("link.incomplete")}</p>
      )}
    </div>
  );
}
