import type { Metadata } from "next";

import { ConfirmSubscriptionButton } from "@/components/newsletter/confirm-subscription-button";
import { getTranslator } from "@/i18n/server";

export const dynamic = "force-dynamic";

export const generateMetadata = async (): Promise<Metadata> => ({
  title: (await getTranslator())("newsletter.confirmTitle"),
  robots: { index: false },
  referrer: "no-referrer",
});

type PageProps = { readonly searchParams: Promise<{ token?: string | string[] }> };

export default async function ConfirmSubscriptionPage({ searchParams }: PageProps) {
  const t = await getTranslator();
  const { token } = await searchParams;
  return (
    <div className="mx-auto max-w-lg space-y-6 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">{t("newsletter.confirmTitle")}</h1>
      {typeof token === "string" && token ? (
        <ConfirmSubscriptionButton token={token} />
      ) : (
        <p>{t("link.incomplete")}</p>
      )}
    </div>
  );
}
