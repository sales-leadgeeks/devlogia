import type { Metadata } from "next";

import { StopRepliesButton } from "@/components/blog/stop-replies-button";
import { getTranslator } from "@/i18n/server";
import { readSignedValue } from "@/lib/security/signed-link";

export const dynamic = "force-dynamic";

export const generateMetadata = async (): Promise<Metadata> => ({
  title: (await getTranslator())("replies.title"),
  robots: { index: false },
  referrer: "no-referrer",
});

type PageProps = { searchParams: Promise<{ token?: string | string[] }> };

export default async function StopRepliesPage({ searchParams }: PageProps) {
  const t = await getTranslator();
  const { token } = await searchParams;
  const email = typeof token === "string" ? readSignedValue("comment-replies", token) : null;

  return (
    <div className="mx-auto max-w-lg space-y-5 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">{t("replies.title")}</h1>
      {email && typeof token === "string" ? (
        <StopRepliesButton token={token} email={email} />
      ) : (
        <p>{t("link.incomplete")}</p>
      )}
    </div>
  );
}
