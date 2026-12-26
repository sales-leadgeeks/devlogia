import { DEFAULT_LOCALE, localePath, LOCALES, toLocale, type Locale } from "@/i18n/config";
import { xml, xmlResponse } from "@/lib/blog/feeds";
import { authorHref, postHref, seriesHref, tagHref } from "@/lib/blog/links";
import { route } from "@/lib/api/handler";
import { notFound } from "@/lib/api/errors";
import { publiclyVisible } from "@/lib/cms/visibility";
import { isDatabaseEnabled, prisma } from "@/lib/prisma";
import { parseRateLimit } from "@/lib/ratelimit";
import { siteConfig } from "@/lib/seo";
import { z } from "zod";

/** The protocol allows 50,000 addresses in one file. */
const MAX_URLS = 45_000;

/** One page and the languages it can be read in. */
type Entry = { readonly path: string; readonly updatedAt?: Date; readonly locales?: readonly Locale[] };

const SECTIONS = ["/", "/blog", "/blog/tags", "/blog/series", "/blog/archive", "/subscribe", "/contact"];

async function loadEntries(): Promise<Entry[]> {
  const sections = SECTIONS.map((path) => ({ path }));
  if (!isDatabaseEnabled) {
    return sections;
  }
  const where = publiclyVisible();
  const [posts, pages, tags, series, authors] = await Promise.all([
    prisma.post.findMany({
      where,
      orderBy: { publishedAt: "desc" },
      select: { slug: true, updatedAt: true, locale: true, translations: { where: { status: "PUBLISHED" }, select: { locale: true, updatedAt: true } } },
    }),
    prisma.page.findMany({ where, select: { slug: true, updatedAt: true } }),
    prisma.tag.findMany({ where: { posts: { some: { post: where } } }, select: { slug: true } }),
    prisma.series.findMany({ where: { posts: { some: where } }, select: { slug: true } }),
    prisma.user.findMany({ where: { slug: { not: null }, name: { not: null }, posts: { some: where } }, select: { slug: true } }),
  ]);
  return [
    ...sections,
    ...posts.map((post) => ({
      path: postHref(post.slug),
      updatedAt: post.translations.reduce((latest, { updatedAt }) => (updatedAt > latest ? updatedAt : latest), post.updatedAt),
      locales: [...new Set([post.locale, ...post.translations.map(({ locale }) => locale)].map(toLocale))],
    })),
    ...pages.map((page) => ({ path: `/${page.slug}`, updatedAt: page.updatedAt, locales: [DEFAULT_LOCALE] })),
    ...series.map(({ slug }) => ({ path: seriesHref(slug) })),
    ...authors.flatMap(({ slug }) => (slug ? [{ path: authorHref(slug) }] : [])),
    ...tags.map(({ slug }) => ({ path: tagHref(encodeURIComponent(slug)) })),
  ];
}

const absolute = (locale: Locale, path: string) => xml(`${siteConfig.url}${localePath(locale, path)}`);

/** One `<url>` per language. Each names all languages, the way search engines ask for it. */
function urls({ path, updatedAt, locales = LOCALES }: Entry) {
  const alternates =
    locales.length > 1
      ? locales.map((locale) => `<xhtml:link rel="alternate" hreflang="${locale}" href="${absolute(locale, path)}"/>`).join("")
      : "";
  const lastmod = updatedAt ? `<lastmod>${updatedAt.toISOString()}</lastmod>` : "";
  return locales.map((locale) => `  <url><loc>${absolute(locale, path)}</loc>${lastmod}${alternates}</url>`);
}

/** Every public page. A site with more pages than fit in one file gets a list of files instead. */
export function renderSitemap(entries: readonly Entry[], part?: number, maxUrls = MAX_URLS): string | null {
  const all = entries.flatMap(urls);
  const parts = Math.max(1, Math.ceil(all.length / maxUrls));
  const head = '<?xml version="1.0" encoding="UTF-8"?>\n';
  if (part === undefined && parts > 1) {
    const files = Array.from({ length: parts }, (_, index) => `  <sitemap><loc>${siteConfig.url}/sitemap.xml?part=${index + 1}</loc></sitemap>`);
    return `${head}<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${files.join("\n")}\n</sitemapindex>\n`;
  }
  const index = (part ?? 1) - 1;
  if (index >= parts) {
    return null;
  }
  const visible = all.slice(index * maxUrls, (index + 1) * maxUrls).join("\n");
  return `${head}<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${visible}\n</urlset>\n`;
}

/** Shared by `/sitemap.xml`, which `robots.txt` names, and the older `/api/sitemap`. */
export const sitemapRoute = route(
  {
    access: "public",
    query: z.object({ part: z.coerce.number().int().min(1).max(1000).optional() }),
    requiresDatabase: false,
    rateLimit: {
      name: "sitemap",
      limit: parseRateLimit(process.env.SITEMAP_RATE_LIMIT, 60),
      windowMs: parseRateLimit(process.env.SITEMAP_RATE_LIMIT_WINDOW_MS, 60_000),
    },
  },
  async ({ request, query: { part } }) => {
    const body = renderSitemap(await loadEntries(), part);
    if (!body) {
      throw notFound("There is no such part");
    }
    return xmlResponse(request, body, "application/xml");
  },
);
