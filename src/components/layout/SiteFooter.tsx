import Link from "next/link";

import { ThemeToggle } from "@/components/theme/theme-toggle";
import type { Translator } from "@/i18n/translate";
import { isBetaModuleEnabled } from "@/lib/feature-flags";
import { siteConfig } from "@/lib/seo";

type FooterLink = { readonly href: string; readonly label: string; readonly isFile?: boolean };

export function SiteFooter({ t }: { readonly t: Translator }) {
  const columns: ReadonlyArray<{ title: string; links: readonly FooterLink[] }> = [
    {
      title: t("footer.read"),
      links: [
        { href: t.href("/blog"), label: t("nav.journal") },
        { href: t.href("/blog/tags"), label: t("footer.topics") },
        { href: t.href("/blog/archive"), label: t("footer.archive") },
        { href: t.href("/blog/saved"), label: t("footer.saved") },
        { href: t.href("/subscribe"), label: t("footer.newsletter") },
        { href: t.href("/rss.xml"), label: t("footer.rss"), isFile: true },
      ],
    },
    {
      title: t("footer.site"),
      links: [
        { href: t.href("/about"), label: t("footer.about") },
        { href: t.href("/contact"), label: t("footer.contact") },
        { href: "/admin/dashboard", label: t("footer.console") },
        ...(isBetaModuleEnabled("devportal") ? [{ href: "/developers", label: t("nav.developers") }] : []),
      ],
    },
    {
      title: t("footer.legal"),
      links: [
        { href: t.href("/privacy"), label: t("footer.privacy") },
        { href: t.href("/terms"), label: t("footer.terms") },
        { href: t.href("/cookies"), label: t("footer.cookies") },
      ],
    },
  ];

  return (
    <footer data-inverted="" className="border-t border-border/70 bg-foreground text-background">
      <div className="mx-auto max-w-[90rem] px-4 py-14 sm:px-6 lg:px-10 lg:py-20">
        <div className="grid gap-12 border-b border-background/15 pb-14 max-sm:grid-cols-2 sm:grid-cols-3 lg:grid-cols-[1.4fr_repeat(3,1fr)]">
          <div className="max-w-sm space-y-4 max-sm:col-span-2 sm:col-span-3 lg:col-span-1">
            <p className="text-xl font-semibold tracking-tight">{siteConfig.name}</p>
            <p className="text-sm leading-7 text-background/75">{t("footer.tagline")}</p>
          </div>
          {columns.map(({ title, links }) => (
            <div key={title} className="space-y-4">
              <h2 className="text-sm font-semibold">{title}</h2>
              <ul className="space-y-3 text-sm text-background/75">
                {links.map(({ href, label, isFile }) => (
                  <li key={href}>
                    {isFile ? (
                      <a href={href} className="transition hover:text-background">
                        {label}
                      </a>
                    ) : (
                      <Link href={href} prefetch={false} className="transition hover:text-background">
                        {label}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 pt-8 text-xs text-background/70">
          <p>
            © {new Date().getFullYear()} {siteConfig.name}
          </p>
          <ThemeToggle />
        </div>
      </div>
    </footer>
  );
}
