"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";

import { DEFAULT_LOCALE, type Locale } from "@/i18n/config";
import { en, type Messages } from "@/i18n/messages/en";
import { createTranslator, type Translator } from "@/i18n/translate";

/** English without a provider, which is what the console uses. */
const TranslatorContext = createContext<Translator>(createTranslator(DEFAULT_LOCALE, en));

type I18nProviderProps = {
  readonly locale: Locale;
  /** Only for other languages than English, which is part of the script already. */
  readonly messages?: Messages;
  readonly children: ReactNode;
};

export function I18nProvider({ locale, messages = en, children }: I18nProviderProps) {
  const translator = useMemo(() => createTranslator(locale, messages), [locale, messages]);
  return <TranslatorContext value={translator}>{children}</TranslatorContext>;
}

/** The texts of the page in client components. Server components use `getTranslator()`. */
export const useTranslator = () => useContext(TranslatorContext);
