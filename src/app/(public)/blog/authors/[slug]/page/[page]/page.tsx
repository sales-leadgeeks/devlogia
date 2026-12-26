import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AuthorPosts } from "@/components/blog/author-posts";
import { authorHref, pageHref, parsePageNumber } from "@/lib/blog/links";
import { getAuthor } from "@/lib/blog/queries";
import { buildMetadata, siteConfig } from "@/lib/seo";

export const revalidate = 300;

type PageProps = { readonly params: Promise<{ slug: string; page: string }> };

export const generateStaticParams = () => [];

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug, page: rawPage } = await params;
  const page = parsePageNumber(rawPage) ?? 1;
  return buildMetadata({
    title: `${(await getAuthor(slug))?.name ?? "Author"}, page ${page}`,
    alternates: { canonical: `${siteConfig.url}${pageHref(authorHref(slug), page)}` },
  });
}

export default async function LaterAuthorPage({ params }: PageProps) {
  const { slug, page: rawPage } = await params;
  const page = parsePageNumber(rawPage);
  if (!page) {
    notFound();
  }
  return <AuthorPosts slug={slug} page={page} />;
}
