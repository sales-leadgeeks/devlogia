import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { findTag, readTagSlug, TagPosts } from "@/components/blog/tag-posts";
import { getTranslator } from "@/i18n/server";
import { pageHref, parsePageNumber, tagHref } from "@/lib/blog/links";
import { buildAlternates, buildMetadata } from "@/lib/seo";

export const revalidate = 300;

type PageProps = { readonly params: Promise<{ slug: string; page: string }> };

export const generateStaticParams = () => [];

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug: rawSlug, page: rawPage } = await params;
  const slug = readTagSlug(rawSlug);
  const page = parsePageNumber(rawPage) ?? 1;
  const t = await getTranslator();
  const title = (await findTag(slug))?.name ?? t("blog.topic");
  return buildMetadata({
    title: t("blog.titlePage", { title, page }),
    alternates: buildAlternates(pageHref(tagHref(slug), page), t.locale),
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
