import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";
import readingTime from "reading-time";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Calendar date in UTC, so the server, the CDN cache and the browser all print the same day. */
export function formatDate(date: Date | string, locale = "en-US") {
  const value = typeof date === "string" ? new Date(date) : date;
  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(value);
}

/**
 * What a slug field may contain while someone is typing in it. Unlike `slugify` it keeps a hyphen
 * at the end, otherwise nobody could type the next word.
 */
export function slugInput(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trimStart()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 120);
}

/** URL slug from any text. Accents are folded ("Café" to "cafe"); other scripts yield "". */
export function slugify(value: string) {
  return slugInput(value).replace(/^-|-$/g, "");
}

/**
 * Slug for a tag. Tags in other scripts keep their letters, percent-encoded in URLs: dropping them
 * would give every such tag the same empty slug.
 */
export function tagSlug(name: string) {
  return slugify(name) || name.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, "-").slice(0, 120);
}

export function estimateReadingTime(content: string) {
  const { text } = readingTime(content);
  return text;
}

export function clamp(value: number, min: number, max: number) {
  if (Number.isNaN(value) || Number.isNaN(min) || Number.isNaN(max)) {
    return min;
  }
  if (min > max) {
    return clamp(value, max, min);
  }
  return Math.min(Math.max(value, min), max);
}

