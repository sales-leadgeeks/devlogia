import { lang } from "next/root-params";

import { toLocale, type Locale } from "@/i18n/config";
import { translatorFor } from "@/i18n/translators";

/** The language of the page that is being rendered. Works in every server component below `[lang]`. */
export const getLocale = async (): Promise<Locale> => toLocale(await lang());

export const getTranslator = async () => translatorFor(await getLocale());
