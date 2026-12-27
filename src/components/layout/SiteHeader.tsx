import Link from "next/link";

import { LanguageSwitch } from "@/components/layout/LanguageSwitch";
import { MobileNav } from "@/components/layout/MobileNav";
import { CommandPaletteTrigger } from "@/components/navigation/CommandPalette";
import { Button } from "@/components/ui/button";
import type { Translator } from "@/i18n/translate";
import { siteConfig } from "@/lib/seo";
import { cn } from "@/lib/utils";

export type NavLink = { readonly href: string; readonly label: string };

type SiteHeaderProps = { readonly t: Translator; readonly links: readonly NavLink[] };

export function SiteHeader({ t, links }: SiteHeaderProps) {
  return (
    <header className="sticky top-0 z-50 w-full border-b border-border/60 bg-background/80 backdrop-blur-xl supports-[backdrop-filter]:bg-background/70">
      <div className="mx-auto flex h-[4.5rem] max-w-[90rem] items-center justify-between gap-3 px-4 sm:px-6 lg:px-10">
        <Link href={t.href("/")} className="group flex items-center gap-3">
          <span
            aria-hidden="true"
            className="grid size-9 place-items-center rounded-xl bg-foreground text-sm font-bold text-background transition-transform group-hover:-rotate-3"
          >
            D
          </span>
          <span className="text-lg font-semibold tracking-[-0.025em]">{siteConfig.name}</span>
        </Link>
        <nav
          aria-label={t("nav.main")}
          className="hidden items-center gap-1 rounded-full border border-border/60 bg-card/70 p-1 text-sm font-medium md:flex"
        >
          {links.map(({ href, label }, index) => (
            <Link
              key={href}
              href={href}
              className={cn(
                "rounded-full px-4 py-2 transition hover:no-underline",
                index === links.length - 1
                  ? "bg-foreground text-background hover:bg-foreground/90 hover:text-background"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-2 sm:gap-3">
          <CommandPaletteTrigger />
          <LanguageSwitch className="hidden sm:flex" />
          <Button
            asChild
            size="sm"
            className="hidden rounded-full bg-foreground px-5 text-background hover:bg-foreground/90 hover:text-background sm:inline-flex"
          >
            <Link href="/admin/login">{t("nav.login")}</Link>
          </Button>
          <MobileNav links={[...links, { href: "/admin/login", label: t("nav.login") }]} />
        </div>
      </div>
    </header>
  );
}
