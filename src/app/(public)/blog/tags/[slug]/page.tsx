import type { Metadata } from "next";

import { findTag, readTagSlug, TagPosts } from "@/components/blog/tag-posts";
import { tagHref } from "@/lib/blog/links";
import { listTags } from "@/lib/blog/queries";
import { buildMetadata, siteConfig } from "@/lib/seo";

export const revalidate = 300;

type PageProps = { readonly params: Promise<{ slug: string }> };

export const generateStaticParams = async () => (await listTags()).map(({ slug }) => ({ slug }));

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const slug = readTagSlug((await params).slug);
  const tag = await findTag(slug);
  return buildMetadata({
    title: tag?.name ?? "Topic not found",
    description: tag ? `Articles about ${tag.name}.` : undefined,
    alternates: { canonical: `${siteConfig.url}${tagHref(slug)}` },
  });
}

export default async function TagPage({ params }: PageProps) {
  return <TagPosts slug={readTagSlug((await params).slug)} page={1} />;
}
