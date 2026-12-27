import { unstable_cache } from "next/cache";
import { z } from "zod";

import { cacheableJson } from "@/lib/api/conditional";
import { route } from "@/lib/api/handler";
import { CONTENT_TAG } from "@/lib/cms/cache-tag";
import { publiclyVisible } from "@/lib/cms/visibility";
import { findPage } from "@/lib/pagination";
import { isDatabaseEnabled, prisma } from "@/lib/prisma";
import { siteConfig } from "@/lib/seo";
import { parseRateLimit } from "@/lib/ratelimit";
import { pageQuery } from "@/lib/validations/common";

const pagesRateLimit = parseRateLimit(process.env.PAGES_RATE_LIMIT, 120);
const pagesRateWindow = parseRateLimit(process.env.PAGES_RATE_LIMIT_WINDOW_MS, 60_000);

type PublicPage = {
  id: string;
  title: string;
  slug: string;
  published: boolean;
  updatedAt: string;
  url: string;
};

const PAGE_SIZE = 100;

async function listPages(options: { readonly cursor?: string; readonly limit: number }): Promise<{ pages: PublicPage[]; nextCursor: string | null }> {
  if (!isDatabaseEnabled) {
    return { pages: [], nextCursor: null };
  }
  const { items, nextCursor } = await findPage({
    ...options,
    sortBy: "updatedAt",
    find: ({ where, ...page }) =>
      prisma.page.findMany({
        ...page,
        where: { ...where, ...publiclyVisible() },
        select: { id: true, title: true, slug: true, updatedAt: true },
      }),
  });
  return {
    pages: items.map((page) => ({
      id: page.id,
      title: page.title,
      slug: page.slug,
      // Derived legacy field: only published pages are ever returned.
      published: true,
      updatedAt: page.updatedAt.toISOString(),
      url: `${siteConfig.url}/${page.slug}`,
    })),
    nextCursor,
  };
}

/** Only the first page, which feed readers ask for all the time, is cached. */
const firstPage = unstable_cache(() => listPages({ limit: PAGE_SIZE }), ["api-pages"], { tags: [CONTENT_TAG], revalidate: 60 });

const querySchema = z.object({ ...pageQuery, limit: z.coerce.number().int().min(1).max(PAGE_SIZE).default(PAGE_SIZE) });

export const GET = route(
  {
    access: "public",
    apiKeyScope: "posts:read",
    rateLimit: { name: "pages", limit: pagesRateLimit, windowMs: pagesRateWindow },
    query: querySchema,
    requiresDatabase: false,
  },
  async ({ request, query }) => {
    const page = !query.cursor && query.limit === PAGE_SIZE ? await firstPage() : await listPages(query);
    return cacheableJson(request, page, {
      cacheControl: "public, s-maxage=60, stale-while-revalidate=300",
      lastModified: page.pages[0]?.updatedAt,
    });
  },
);
