import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { BlogIndex } from "@/components/blog/blog-index";
import { pageHref, parsePageNumber } from "@/lib/blog/links";
import { listPosts } from "@/lib/blog/queries";
import { buildMetadata, siteConfig } from "@/lib/seo";

export const revalidate = 300;

type PageProps = { readonly params: Promise<{ page: string }> };

/** Rendered on the first visit and cached. */
export const generateStaticParams = () => [];

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const page = parsePageNumber((await params).page) ?? 1;
  return buildMetadata({
    title: `Journal, page ${page}`,
    alternates: { canonical: `${siteConfig.url}${pageHref("/blog", page)}` },
  });
}

export default async function LaterBlogPage({ params }: PageProps) {
  const page = parsePageNumber((await params).page);
  if (!page || page > (await listPosts({}, page)).pageCount) {
    notFound();
  }
  return <BlogIndex page={page} />;
}
