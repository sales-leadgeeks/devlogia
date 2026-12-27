import type { Metadata } from "next";

import { findTag, readTagSlug, TagPosts } from "@/components/blog/tag-posts";
import { getTranslator } from "@/i18n/server";
import { tagHref } from "@/lib/blog/links";
import { listTags } from "@/lib/blog/queries";
import { buildAlternates, buildMetadata } from "@/lib/seo";

export const revalidate = 300;

type PageProps = { readonly params: Promise<{ slug: string }> };

export const generateStaticParams = async () => (await listTags()).map(({ slug }) => ({ slug }));

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const slug = readTagSlug((await params).slug);
  const t = await getTranslator();
  const tag = await findTag(slug);
  return buildMetadata({
    title: tag?.name ?? t("blog.notFound"),
    description: tag ? t("blog.topicDescription", { topic: tag.name }) : undefined,
    alternates: buildAlternates(tagHref(slug), t.locale),
  });
}

export default async function TagPage({ params }: PageProps) {
  return <TagPosts slug={readTagSlug((await params).slug)} page={1} />;
}
