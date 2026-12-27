import { localePath, type Locale } from "@/i18n/config";
import type { MessageKey, Messages } from "@/i18n/messages/en";

type Values = Readonly<Record<string, string | number>>;
type PluralKey = MessageKey extends infer Key ? (Key extends `${infer Name}.other` ? Name : never) : never;

export type Translator = {
  (key: MessageKey, values?: Values): string;
  readonly locale: Locale;
  /** The form for a number: "1 article", "2 articles". */
  count(key: PluralKey, count: number): string;
  /** The address of a page in this language. */
  href(path: string): string;
  /** A calendar date in UTC, so that the server, the cache and the browser agree on the day. */
  date(value: string | Date): string;
  month(year: number, month: number): string;
};

const fill = (text: string, values: Values = {}) => text.replace(/\{(\w+)\}/g, (match, name) => String(values[name] ?? match));

export function createTranslator(locale: Locale, messages: Messages): Translator {
  const plural = new Intl.PluralRules(locale);
  const number = new Intl.NumberFormat(locale);
  const day = new Intl.DateTimeFormat(locale, { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
  const month = new Intl.DateTimeFormat(locale, { year: "numeric", month: "long", timeZone: "UTC" });

  return Object.assign((key: MessageKey, values?: Values) => fill(messages[key], values), {
    locale,
    count: (key: PluralKey, count: number) =>
      fill(messages[`${key}.${plural.select(count) === "one" ? "one" : "other"}` as MessageKey], { count: number.format(count) }),
    href: (path: string) => localePath(locale, path),
    date: (value: string | Date) => day.format(new Date(value)),
    month: (year: number, index: number) => month.format(new Date(Date.UTC(year, index - 1, 1))),
  });
}
