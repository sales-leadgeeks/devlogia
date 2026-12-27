import type { Metadata } from "next";

import { DEFAULT_LOCALE, localePath, LOCALES, type Locale } from "@/i18n/config";

/** Without a slash at the end, because paths start with one. */
const defaultUrl = (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || "http://localhost:3001").trim().replace(/\/+$/, "");

export const siteConfig = {
  name: "Devlogia",
  description:
    "Devlogia is a developer-first personal blog CMS with MDX, autosave, and production-ready workflows.",
  url: defaultUrl,
  author: "Devlogia",
  /** For pages without a picture of their own. */
  ogImage: new URL("/og-default.png", defaultUrl).toString(),
  logo: "/og-default.png",
};

export function buildMetadata(overrides: Metadata = {}): Metadata {
  const metadata: Metadata = {
    metadataBase: new URL(siteConfig.url),
    title: {
      default: siteConfig.name,
      template: `%s · ${siteConfig.name}`,
    },
    description: siteConfig.description,
    applicationName: siteConfig.name,
    authors: [{ name: siteConfig.author }],
    openGraph: {
      title: siteConfig.name,
      description: siteConfig.description,
      url: siteConfig.url,
      siteName: siteConfig.name,
      images: [
        {
          url: siteConfig.ogImage,
          width: 1200,
          height: 630,
          alt: siteConfig.name,
        },
      ],
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      images: [siteConfig.ogImage],
    },
    alternates: {
      canonical: siteConfig.url,
    },
    ...overrides,
  };

  return metadata;
}

type BlogPostingJsonLdOptions = {
  title: string;
  description: string;
  url: string;
  publishedAt: string;
  updatedAt: string;
  keywords?: string[];
  authorName?: string;
  authorUrl?: string;
  image?: string;
  language?: Locale;
};

export function buildOrganizationJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: siteConfig.name,
    url: siteConfig.url,
    logo: new URL(siteConfig.logo, siteConfig.url).toString(),
  };
}

export function buildBreadcrumbJsonLd(items: Array<{ name: string; url: string }>) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: item.url,
    })),
  };
}

export function buildBlogPostingJsonLd(options: BlogPostingJsonLdOptions) {
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: options.title,
    description: options.description,
    url: options.url,
    mainEntityOfPage: options.url,
    ...(options.language ? { inLanguage: options.language } : {}),
    datePublished: options.publishedAt,
    dateModified: options.updatedAt,
    author: {
      "@type": "Person",
      name: options.authorName ?? siteConfig.author,
      ...(options.authorUrl ? { url: options.authorUrl } : {}),
    },
    ...(options.image ? { image: new URL(options.image, siteConfig.url).toString() } : {}),
    publisher: {
      "@type": "Organization",
      name: siteConfig.name,
      logo: {
        "@type": "ImageObject",
        url: new URL(siteConfig.logo, siteConfig.url).toString(),
      },
    },
    keywords: options.keywords,
  };
}

/**
 * Where a page lives in each language, for search engines. `path` has no language. A page that
 * exists in some languages only points to the one it was written in.
 */
export function buildAlternates(path: string, locale: Locale, locales: readonly Locale[] = LOCALES): Metadata["alternates"] {
  const url = (target: Locale) => `${siteConfig.url}${localePath(target, path)}`;
  const main = locales.includes(DEFAULT_LOCALE) ? DEFAULT_LOCALE : locales[0];
  return {
    canonical: url(locales.includes(locale) ? locale : main),
    languages: { ...Object.fromEntries(locales.map((target) => [target, url(target)])), "x-default": url(main) },
  };
}
