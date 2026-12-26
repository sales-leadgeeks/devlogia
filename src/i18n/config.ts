/** The languages of the public site. The console is in English. */
export const LOCALES = ["en", "id"] as const;
export type Locale = (typeof LOCALES)[number];

/** Has no prefix in addresses: `/blog` is English, `/id/blog` Indonesian. */
export const DEFAULT_LOCALE: Locale = "en";

/** Each language in its own words, the way people look for it. */
export const LOCALE_NAMES: Record<Locale, string> = { en: "English", id: "Bahasa Indonesia" };

export const isLocale = (value: string | null | undefined): value is Locale => (LOCALES as readonly string[]).includes(value ?? "");
export const toLocale = (value: string | null | undefined): Locale => (isLocale(value) ? value : DEFAULT_LOCALE);

/** The address of a page in a language. `path` starts with a slash and has no language. */
export const localePath = (locale: Locale, path: string) =>
  locale === DEFAULT_LOCALE ? path : `/${locale}${path === "/" ? "" : path}`;

/** Splits an address into its language and the rest. */
export function splitLocale(pathname: string): { readonly locale: Locale | null; readonly path: string } {
  const [, first = "", ...rest] = pathname.split("/");
  return isLocale(first) ? { locale: first, path: `/${rest.join("/")}` } : { locale: null, path: pathname };
}

/** Parts of the site that exist in English only. */
export const isEnglishOnly = (path: string) => /^\/(api-docs|developers)(\/|$)/.test(path);
