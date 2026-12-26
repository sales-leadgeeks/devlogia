"use client";

import { usePathname } from "next/navigation";

import { useTranslator } from "@/i18n/client";
import { isEnglishOnly, LOCALE_NAMES, localePath, LOCALES, splitLocale } from "@/i18n/config";
import { cn } from "@/lib/utils";

/** Opens the same page in another language. */
export function LanguageSwitch({ className }: { readonly className?: string }) {
  const t = useTranslator();
  // While the page is built this is the inner address with the language, in the browser the public one.
  const { path } = splitLocale(usePathname());
  if (isEnglishOnly(path)) {
    return null;
  }

  return (
    <ul aria-label={t("nav.language")} className={cn("items-center gap-1 text-sm", className)}>
      {LOCALES.map((locale) => (
        <li key={locale}>
          {/* A plain link: another language is another document. */}
          <a
            href={localePath(locale, path)}
            hrefLang={locale}
            lang={locale}
            aria-current={locale === t.locale ? "true" : undefined}
            className={cn(
              "grid min-w-8 place-items-center rounded-md px-1.5 py-1 font-medium hover:no-underline",
              locale === t.locale ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <span className="uppercase">{locale}</span>
            <span className="sr-only">, {LOCALE_NAMES[locale]}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
