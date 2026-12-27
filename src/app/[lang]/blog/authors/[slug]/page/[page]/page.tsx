import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AuthorPosts } from "@/components/blog/author-posts";
import { getTranslator } from "@/i18n/server";
import { authorHref, pageHref, parsePageNumber } from "@/lib/blog/links";
import { getAuthor } from "@/lib/blog/queries";
import { buildAlternates, buildMetadata } from "@/lib/seo";

export const revalidate = 300;

type PageProps = { readonly params: Promise<{ slug: string; page: string }> };

export const generateStaticParams = () => [];

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug, page: rawPage } = await params;
  const page = parsePageNumber(rawPage) ?? 1;
  const t = await getTranslator();
  const title = (await getAuthor(slug))?.name ?? t("blog.notFound");
  return buildMetadata({
    title: t("blog.titlePage", { title, page }),
    alternates: buildAlternates(pageHref(authorHref(slug), page), t.locale),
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
