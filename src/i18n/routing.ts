import { DEFAULT_LOCALE, isEnglishOnly, localePath, splitLocale } from "@/i18n/config";

/**
 * The first part of every address that is not a public page: the console, the API and files. All
 * other addresses are pages in a language. A test compares this list with `src/app` and `public`.
 */
export const OTHER_ROOTS: ReadonlySet<string> = new Set([
  "_next",
  "admin",
  "api",
  "apple-icon.png",
  "icon.svg",
  "icons",
  "internal",
  "landing",
  "maintenance",
  "manifest.webmanifest",
  "og-default.png",
  "preview",
  "robots.txt",
  "sandbox",
  "sitemap.xml",
  "sw.js",
  "uploads",
]);

export type LocaleDecision =
  | { readonly type: "none" }
  /** The page lives at another address for the router than for the visitor. */
  | { readonly type: "rewrite"; readonly pathname: string }
  | { readonly type: "redirect"; readonly pathname: string };

/**
 * English pages have no language in their address, but the router needs one, so `/blog` is answered
 * by `/en/blog`. Every page has one address only: `/en/blog` leads to `/blog`.
 */
export function decideLocale(pathname: string): LocaleDecision {
  const { locale, path } = splitLocale(pathname);
  if (locale === DEFAULT_LOCALE || (locale && isEnglishOnly(path))) {
    return { type: "redirect", pathname: localePath(DEFAULT_LOCALE, path) };
  }
  if (locale || OTHER_ROOTS.has(pathname.split("/")[1])) {
    return { type: "none" };
  }
  return { type: "rewrite", pathname: `/${DEFAULT_LOCALE}${pathname === "/" ? "" : pathname}` };
}
