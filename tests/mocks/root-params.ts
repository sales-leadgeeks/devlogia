import { DEFAULT_LOCALE, type Locale } from "@/i18n/config";

/** Next.js makes this module from the folder `[lang]`. Tests choose the language with `setLang`. */
let current: Locale = DEFAULT_LOCALE;

export const setLang = (locale: Locale) => {
  current = locale;
};
export const lang = async () => current;
