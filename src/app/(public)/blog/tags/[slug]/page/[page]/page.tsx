import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { findTag, readTagSlug, TagPosts } from "@/components/blog/tag-posts";
import { pageHref, parsePageNumber, tagHref } from "@/lib/blog/links";
import { buildMetadata, siteConfig } from "@/lib/seo";

export const revalidate = 300;

type PageProps = { readonly params: Promise<{ slug: string; page: string }> };

export const generateStaticParams = () => [];

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug: rawSlug, page: rawPage } = await params;
  const slug = readTagSlug(rawSlug);
  const page = parsePageNumber(rawPage) ?? 1;
  return buildMetadata({
    title: `${(await findTag(slug))?.name ?? "Topic"}, page ${page}`,
    alternates: { canonical: `${siteConfig.url}${pageHref(tagHref(slug), page)}` },
  });
}

export default async function LaterTagPage({ params }: PageProps) {
  const { slug, page: rawPage } = await params;
  const page = parsePageNumber(rawPage);
  if (!page) {
    notFound();
  }
  return <TagPosts slug={readTagSlug(slug)} page={page} />;
}
