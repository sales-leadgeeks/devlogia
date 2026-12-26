import type { Metadata } from "next";

import { BlogIndex } from "@/components/blog/blog-index";
import { buildMetadata, siteConfig } from "@/lib/seo";

export const revalidate = 300;

export const metadata: Metadata = buildMetadata({
  title: "Journal",
  description: "Field notes on engineering, product craft, and the systems behind resilient digital businesses.",
  alternates: { canonical: `${siteConfig.url}/blog` },
});

export default function BlogPage() {
  return <BlogIndex page={1} />;
}
