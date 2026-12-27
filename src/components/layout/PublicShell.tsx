import type { ReactNode } from "react";

import { VisitCounter } from "@/components/site/VisitCounter";
import { VisitStatistics } from "@/components/site/VisitStatistics";
import { JsonLd } from "@/components/json-ld";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { CommandPalette } from "@/components/navigation/CommandPalette";
import type { Translator } from "@/i18n/translate";
import { isBetaModuleEnabled } from "@/lib/feature-flags";
import { buildOrganizationJsonLd } from "@/lib/seo";

type PublicShellProps = { readonly t: Translator; readonly children: ReactNode };

/** Header, footer and everything else around a public page. */
export function PublicShell({ t, children }: PublicShellProps) {
  const docs = isBetaModuleEnabled("devportal") ? [{ href: "/developers", label: t("nav.docs") }] : [];
  const links = [
    { href: `${t.href("/")}#features`, label: t("nav.features") },
    ...docs,
    { href: t.href("/blog"), label: t("nav.journal") },
  ];
  const paletteLinks = [
    { href: t.href("/"), label: t("home") },
    { href: t.href("/blog"), label: t("nav.journal") },
    { href: t.href("/blog/tags"), label: t("footer.topics") },
    { href: t.href("/blog/saved"), label: t("footer.saved") },
    { href: t.href("/subscribe"), label: t("footer.newsletter") },
    { href: t.href("/contact"), label: t("footer.contact") },
    ...docs.map(({ href }) => ({ href, label: t("nav.developers") })),
  ];

  return (
    <>
      <CommandPalette links={paletteLinks} />
      <div className="flex min-h-screen w-full flex-col">
        {/* Early, so that people who move with the keyboard meet the question before the page behind it. */}
        <VisitStatistics />
        <SiteHeader t={t} links={links} />
        <main id="main-content" className="flex-1">
          <div className="mx-auto w-full max-w-[90rem] px-4 py-8 sm:px-6 sm:py-12 lg:px-10 lg:py-16">{children}</div>
        </main>
        <SiteFooter t={t} />
        <JsonLd id="organization-jsonld" data={buildOrganizationJsonLd()} />
        <VisitCounter />
      </div>
    </>
  );
}
