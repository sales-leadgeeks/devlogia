"use client";

import { useIsHydrated } from "@/lib/hooks/use-is-hydrated";

const FORMATS = {
  date: { dateStyle: "medium" },
  time: { timeStyle: "short" },
  datetime: { dateStyle: "medium", timeStyle: "short" },
} satisfies Record<string, Intl.DateTimeFormatOptions>;

type LocalTimeProps = {
  readonly value: string | Date;
  readonly format?: keyof typeof FORMATS;
  readonly className?: string;
  /** On pages that are not in the language of the browser. */
  readonly locale?: string;
};

/** A timestamp in the viewer's timezone. The server renders UTC, so hydration always matches. */
export function LocalTime({ value, format = "datetime", className, locale }: LocalTimeProps) {
  const isHydrated = useIsHydrated();
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return null;
  }

  const text = isHydrated
    ? new Intl.DateTimeFormat(locale, FORMATS[format]).format(date)
    : `${new Intl.DateTimeFormat("en-US", { ...FORMATS[format], timeZone: "UTC" }).format(date)}${format === "date" ? "" : " UTC"}`;

  return (
    <time dateTime={date.toISOString()} className={className}>
      {text}
    </time>
  );
}
