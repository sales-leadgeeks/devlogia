import { type Locale } from "@/i18n/config";
import { en, type Messages } from "@/i18n/messages/en";
import { id } from "@/i18n/messages/id";
import { createTranslator, type Translator } from "@/i18n/translate";

const MESSAGES: Record<Locale, Messages> = { en, id };

const translators = new Map<Locale, Translator>();

/** For code that is told the language: route handlers, emails and the document around a page. */
export function translatorFor(locale: Locale): Translator {
  const translator = translators.get(locale) ?? createTranslator(locale, MESSAGES[locale]);
  translators.set(locale, translator);
  return translator;
}

export const messagesFor = (locale: Locale) => MESSAGES[locale];
