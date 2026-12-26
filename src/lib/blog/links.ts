/** Addresses within the journal, without the language. `t.href()` adds it. */
export const postHref = (slug: string) => `/blog/${slug}`;
export const tagHref = (slug: string) => `/blog/tags/${slug}`;
export const authorHref = (slug: string) => `/blog/authors/${slug}`;
export const seriesHref = (slug: string) => `/blog/series/${slug}`;
/** The first page is the list itself. */
export const pageHref = (base: string, page: number) => (page <= 1 ? base : `${base}/page/${page}`);

type Month = { readonly year: number; readonly month: number };

export const archiveHref = ({ year, month }: Month) => `/blog/archive/${year}/${String(month).padStart(2, "0")}`;
export const archiveHrefOf = (date: string) => {
  const day = new Date(date);
  return archiveHref({ year: day.getUTCFullYear(), month: day.getUTCMonth() + 1 });
};

/** "2" of `/blog/page/2`. Null for anything that is not a later page. */
export function parsePageNumber(value: string) {
  return /^[1-9]\d{0,4}$/.test(value) && value !== "1" ? Number(value) : null;
}
