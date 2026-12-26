import type { Metadata } from "next";

import { BlogIndex } from "@/components/blog/blog-index";
import { getTranslator } from "@/i18n/server";
import { buildAlternates, buildMetadata } from "@/lib/seo";

export const revalidate = 300;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslator();
  return buildMetadata({ title: t("blog.name"), description: t("blog.description"), alternates: buildAlternates("/blog", t.locale) });
}

export default function BlogPage() {
  return <BlogIndex page={1} />;
}
