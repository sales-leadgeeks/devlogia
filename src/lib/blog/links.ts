import type { ArchiveMonth } from "@/lib/blog/queries";

export const postHref = (slug: string) => `/blog/${slug}`;
export const tagHref = (slug: string) => `/blog/tags/${slug}`;
export const authorHref = (slug: string) => `/blog/authors/${slug}`;
export const seriesHref = (slug: string) => `/blog/series/${slug}`;
/** The first page is the list itself. */
export const pageHref = (base: string, page: number) => (page <= 1 ? base : `${base}/page/${page}`);

const pad = (month: number) => String(month).padStart(2, "0");
export const archiveHref = ({ year, month }: Pick<ArchiveMonth, "year" | "month">) => `/blog/archive/${year}/${pad(month)}`;
export const archiveHrefOf = (date: string) => {
  const day = new Date(date);
  return archiveHref({ year: day.getUTCFullYear(), month: day.getUTCMonth() + 1 });
};
export const archiveLabel = ({ year, month }: Pick<ArchiveMonth, "year" | "month">) =>
  new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, 1)));

/** "2" of `/blog/page/2`. Null for anything that is not a later page. */
export function parsePageNumber(value: string) {
  return /^[1-9]\d{0,4}$/.test(value) && value !== "1" ? Number(value) : null;
}
