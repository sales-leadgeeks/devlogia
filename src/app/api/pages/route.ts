import { unstable_cache } from "next/cache";

import { cacheableJson } from "@/lib/api/conditional";
import { route } from "@/lib/api/handler";
import { publishedPageWhere } from "@/lib/cms/page-status";
import { siteConfig } from "@/lib/seo";
import { parseRateLimit } from "@/lib/ratelimit";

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

const getPages = unstable_cache(
  async (): Promise<PublicPage[]> => {
    const prismaModule = await import("@/lib/prisma");
    if (!prismaModule.isDatabaseEnabled) {
      return [];
    }

    const pages = await prismaModule.prisma.page.findMany({
      where: publishedPageWhere(),
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        title: true,
        slug: true,
        updatedAt: true,
      },
    });

    return pages.map((page) => ({
      id: page.id,
      title: page.title,
      slug: page.slug,
      // Derived legacy field: only published pages are ever returned.
      published: true,
      updatedAt: page.updatedAt.toISOString(),
      url: `${siteConfig.url}/${page.slug}`,
    }));
  },
  ["api-pages"],
  { revalidate: 60 },
);

export const GET = route(
  {
    access: "public",
    apiKeyScope: "posts:read",
    rateLimit: { name: "pages", limit: pagesRateLimit, windowMs: pagesRateWindow },
    requiresDatabase: false,
  },
  async ({ request }) => {
    const pages = await getPages();
    return cacheableJson(request, { pages }, {
      cacheControl: "public, s-maxage=60, stale-while-revalidate=300",
      lastModified: pages[0]?.updatedAt,
    });
  },
);
