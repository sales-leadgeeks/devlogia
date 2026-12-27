import type { Metadata } from "next";

import { NoticePage } from "@/components/feedback/NoticePage";
import { buttonVariants } from "@/components/ui/button";
import { splitLocale } from "@/i18n/config";
import { translatorFor } from "@/i18n/translators";
import { buildMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

type MaintenancePageProps = { readonly searchParams: Promise<{ readonly from?: string | string[] }> };

/** `from` is the page somebody wanted, see `proxy.ts`. */
async function readTarget(searchParams: MaintenancePageProps["searchParams"]) {
  const { from } = await searchParams;
  const path = typeof from === "string" && /^\/(?![/\\])/.test(from) ? from : "/";
  return { path, t: translatorFor(splitLocale(path).locale ?? "en") };
}

export async function generateMetadata({ searchParams }: MaintenancePageProps): Promise<Metadata> {
  const { t } = await readTarget(searchParams);
  return { ...buildMetadata({ title: t("maintenance.title") }), robots: { index: false, follow: false } };
}

export default async function MaintenancePage({ searchParams }: MaintenancePageProps) {
  const { path, t } = await readTarget(searchParams);
  return (
    <main id="main-content" lang={t.locale}>
      <NoticePage
        code="503"
        title={t("maintenance.title")}
        actions={
          // Not a link inside the app: the page has to be asked for again.
          <a href={path} className={buttonVariants()}>
            {t("tryAgain")}
          </a>
        }
      >
        <p>{t("maintenance.text")}</p>
      </NoticePage>
    </main>
  );
}
