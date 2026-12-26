import Link from "next/link";
import type { ReactNode } from "react";

import { Analytics } from "@/components/analytics";
import { JsonLd } from "@/components/json-ld";
import { TelemetryProvider } from "@/components/telemetry-provider";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { LandingNavbar } from "@/components/landing/landing-navbar";
import { CommandPalette } from "@/components/navigation/CommandPalette";
import { isBetaModuleEnabled } from "@/lib/feature-flags";
import { billingFrontendEnabled } from "@/lib/features";
import { buildOrganizationJsonLd, siteConfig } from "@/lib/seo";

type PublicShellProps = {
  readonly children: ReactNode;
};

/** Header, footer and everything else around a public page. */
export function PublicShell({ children }: PublicShellProps) {
  const showMarketplace = isBetaModuleEnabled("marketplace");
  const showDeveloperDocs = isBetaModuleEnabled("devportal");

  const paletteLinks = [
    { href: "/", label: "Home" },
    { href: "/blog", label: "Journal" },
    { href: "/blog/tags", label: "Topics" },
    { href: "/blog/saved", label: "Saved articles" },
    { href: "/subscribe", label: "Newsletter" },
    ...(showDeveloperDocs ? [{ href: "/developers", label: "Developer documentation" }] : []),
  ];

  return (
    <TelemetryProvider page="public">
      <CommandPalette links={paletteLinks} />
      <div className="flex min-h-screen w-full flex-col">
        <LandingNavbar />
        <main id="main-content" className="flex-1">
          <div className="mx-auto w-full max-w-[90rem] px-4 py-8 sm:px-6 sm:py-12 lg:px-10 lg:py-16">
            {children}
          </div>
        </main>
        <footer className="border-t border-border/70 bg-foreground text-background">
          <div className="mx-auto max-w-[90rem] px-4 py-14 sm:px-6 lg:px-10 lg:py-20">
            <div className="grid gap-12 border-b border-background/15 pb-14 lg:grid-cols-[1.4fr_repeat(4,1fr)]">
              <div className="max-w-sm space-y-5">
                <div className="flex items-center gap-3">
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-background text-sm font-bold text-foreground">
                    D
                  </span>
                  <span className="text-xl font-semibold tracking-tight">
                    {siteConfig.name}
                  </span>
                </div>
                <p className="text-sm leading-7 text-background/75">
                  A publishing workspace for teams who believe thoughtful ideas
                  deserve exceptional presentation.
                </p>
              </div>
              <div className="space-y-4">
                <h2 className="text-sm font-semibold">Product</h2>
                <ul className="space-y-3 text-sm text-background/75">
                  <li>
                    <Link
                      href="/#features"
                      className="transition hover:text-background"
                    >
                      Features
                    </Link>
                  </li>
                  {billingFrontendEnabled ? (
                    <li>
                      <Link
                        href="/#pricing"
                        className="transition hover:text-background"
                      >
                        Pricing
                      </Link>
                    </li>
                  ) : null}
                  {showMarketplace ? (
                    <li>
                      <Link
                        href="/admin/marketplace"
                        className="transition hover:text-background"
                      >
                        Marketplace
                      </Link>
                    </li>
                  ) : null}
                </ul>
              </div>
              <div className="space-y-4">
                <h2 className="text-sm font-semibold">Resources</h2>
                <ul className="space-y-3 text-sm text-background/75">
                  {showDeveloperDocs ? (
                    <li>
                      <Link
                        href="/developers"
                        className="transition hover:text-background"
                      >
                        Documentation
                      </Link>
                    </li>
                  ) : null}
                  <li>
                    <Link
                      href="/blog"
                      className="transition hover:text-background"
                    >
                      Journal
                    </Link>
                  </li>
                  <li>
                    <Link
                      href="/subscribe"
                      className="transition hover:text-background"
                    >
                      Newsletter
                    </Link>
                  </li>
                </ul>
              </div>
              <div className="space-y-4">
                <h2 className="text-sm font-semibold">Company</h2>
                <ul className="space-y-3 text-sm text-background/75">
                  <li>
                    <Link
                      href="/subscribe"
                      className="transition hover:text-background"
                    >
                      Contact
                    </Link>
                  </li>
                  <li>
                    <Link
                      href="/admin/posts"
                      className="transition hover:text-background"
                    >
                      Admin
                    </Link>
                  </li>
                </ul>
              </div>
              <div className="space-y-4">
                <h2 className="text-sm font-semibold">Legal</h2>
                <ul className="space-y-3 text-sm text-background/75">
                  <li>
                    <Link
                      href="/subscribe"
                      className="transition hover:text-background"
                    >
                      Privacy
                    </Link>
                  </li>
                  <li>
                    <Link
                      href="/subscribe"
                      className="transition hover:text-background"
                    >
                      Terms
                    </Link>
                  </li>
                </ul>
              </div>
            </div>
            <div className="flex flex-col gap-3 pt-8 text-xs text-background/70 sm:flex-row sm:items-center sm:justify-between">
              <p>
                © {new Date().getFullYear()} {siteConfig.name}. Built for deep
                writing.
              </p>
              <ThemeToggle />
            </div>
          </div>
        </footer>
        <JsonLd id="organization-jsonld" data={buildOrganizationJsonLd()} />
        <Analytics />
      </div>
    </TelemetryProvider>
  );
}
