import type { ReactNode } from "react";

import { PublicShell } from "@/components/layout/PublicShell";
import { RootDocument, VIEWPORT } from "@/app/RootDocument";
import { LOCALES } from "@/i18n/config";
import { getLocale } from "@/i18n/server";
import { translatorFor } from "@/i18n/translators";
import { buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata();
export const viewport = VIEWPORT;

export const generateStaticParams = () => LOCALES.map((lang) => ({ lang }));

export default async function PublicLayout({ children }: { readonly children: ReactNode }) {
  const locale = await getLocale();
  return (
    <RootDocument locale={locale}>
      <PublicShell t={translatorFor(locale)}>{children}</PublicShell>
    </RootDocument>
  );
}
