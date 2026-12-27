import type { Metadata } from "next";

import { ListHeader } from "@/components/blog/list-header";
import { OfflineArticles } from "@/components/blog/offline-articles";
import { getTranslator } from "@/i18n/server";
import { buildMetadata } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslator();
  return { ...buildMetadata({ title: t("offline.title") }), robots: { index: false } };
}

/** Stored on the device of readers who save articles, and shown when a page cannot be loaded. */
export default async function OfflinePage() {
  const t = await getTranslator();
  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <ListHeader eyebrow={t("saved.eyebrow")} title={t("offline.title")}>{t("offline.intro")}</ListHeader>
      <OfflineArticles hasOwnHeading />
    </div>
  );
}
