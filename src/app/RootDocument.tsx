import type { Viewport } from "next";
import type { ReactNode } from "react";

import { ThemeProvider } from "@/components/theme/theme-provider";
import { ThemeScript } from "@/components/theme/theme-script";
import { SkipLink } from "@/components/ui/skip-link";
import { Toaster } from "@/components/ui/toaster";
import { I18nProvider } from "@/i18n/client";
import { DEFAULT_LOCALE, type Locale } from "@/i18n/config";
import { messagesFor, translatorFor } from "@/i18n/translators";
import "@/styles/globals.css";

/** The bar of the browser gets the color of the page. */
export const VIEWPORT: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f8fafb" },
    { media: "(prefers-color-scheme: dark)", color: "#080b17" },
  ],
};

type RootDocumentProps = { readonly locale?: Locale; readonly children: ReactNode };

/**
 * The document around every page. There are several root layouts, because the public pages have their
 * language in the address and the console does not.
 */
export function RootDocument({ locale = DEFAULT_LOCALE, children }: RootDocumentProps) {
  return (
    <html lang={locale} suppressHydrationWarning>
      <head>
        <ThemeScript />
      </head>
      <body className="bg-background font-sans text-foreground antialiased">
        <I18nProvider locale={locale} messages={locale === DEFAULT_LOCALE ? undefined : messagesFor(locale)}>
          <ThemeProvider>
            {/* First, because leaving its last button gives the focus back. At the end of the page that was a circle. */}
            <Toaster />
            <SkipLink label={translatorFor(locale)("nav.skip")} />
            {children}
          </ThemeProvider>
        </I18nProvider>
      </body>
    </html>
  );
}
