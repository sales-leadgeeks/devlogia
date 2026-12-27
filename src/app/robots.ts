import type { MetadataRoute } from "next";

import { siteConfig } from "@/lib/seo";

/** Not while building, because the address of the site may only be known later. */
export const dynamic = "force-dynamic";

const resolvedUrl = new URL(siteConfig.url);
const productionOrigin = resolvedUrl.origin;

export default function robots(): MetadataRoute.Robots {
  const sitemapUrl = `${productionOrigin}/sitemap.xml`;

  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/admin", "/api/admin"],
    },
    sitemap: [sitemapUrl],
    host: resolvedUrl.host,
  } satisfies MetadataRoute.Robots;
}
