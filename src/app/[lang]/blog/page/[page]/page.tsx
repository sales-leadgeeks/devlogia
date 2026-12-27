import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { BlogIndex } from "@/components/blog/blog-index";
import { getLocale, getTranslator } from "@/i18n/server";
import { pageHref, parsePageNumber } from "@/lib/blog/links";
import { listPosts } from "@/lib/blog/queries";
import { buildAlternates, buildMetadata } from "@/lib/seo";

export const revalidate = 300;

type PageProps = { readonly params: Promise<{ page: string }> };

/** Rendered on the first visit and cached. */
export const generateStaticParams = () => [];

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const t = await getTranslator();
  const page = parsePageNumber((await params).page) ?? 1;
  return buildMetadata({
    title: t("blog.pageTitle", { page }),
    alternates: buildAlternates(pageHref("/blog", page), t.locale),
  });
}

export default async function LaterBlogPage({ params }: PageProps) {
  const page = parsePageNumber((await params).page);
  if (!page || page > (await listPosts({}, page, await getLocale())).pageCount) {
    notFound();
  }
  return <BlogIndex page={page} />;
}
