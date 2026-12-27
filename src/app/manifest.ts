import type { MetadataRoute } from "next";

import { translatorFor } from "@/i18n/translators";
import { siteConfig } from "@/lib/seo";

/** What phones and computers need to install the site as an app. */
export default function manifest(): MetadataRoute.Manifest {
  const t = translatorFor("en");
  return {
    id: "/",
    name: siteConfig.name,
    short_name: siteConfig.name,
    description: siteConfig.description,
    start_url: "/blog",
    scope: "/",
    display: "standalone",
    lang: "en",
    background_color: "#0f172a",
    theme_color: "#0f172a",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: t("saved.title"), url: "/blog/saved" },
      { name: t("search"), url: "/search" },
    ],
  };
}
