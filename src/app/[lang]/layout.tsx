import type { ReactNode } from "react";

import { PublicShell } from "@/components/layout/PublicShell";
import { RootDocument, VIEWPORT } from "@/app/RootDocument";
import { getLocale } from "@/i18n/server";
import { translatorFor } from "@/i18n/translators";
import { buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata();
export const viewport = VIEWPORT;

/**
 * No page is rendered during the build. The first visit renders it, and after that it is cached. So
 * a build needs no database, and one build (or Docker image) can run with any settings.
 */
export const generateStaticParams = () => [];

export default async function PublicLayout({ children }: { readonly children: ReactNode }) {
  const locale = await getLocale();
  return (
    <RootDocument locale={locale}>
      <PublicShell t={translatorFor(locale)}>{children}</PublicShell>
    </RootDocument>
  );
}
