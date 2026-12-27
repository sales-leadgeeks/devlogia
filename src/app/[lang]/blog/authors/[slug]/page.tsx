import type { Metadata } from "next";

import { AuthorPosts } from "@/components/blog/author-posts";
import { getTranslator } from "@/i18n/server";
import { authorHref } from "@/lib/blog/links";
import { getAuthor } from "@/lib/blog/queries";
import { buildAlternates, buildMetadata } from "@/lib/seo";

export const revalidate = 300;

type PageProps = { readonly params: Promise<{ slug: string }> };

export const generateStaticParams = () => [];

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const t = await getTranslator();
  const author = await getAuthor(slug);
  return buildMetadata({
    title: author?.name ?? t("blog.notFound"),
    description: author?.bio ?? (author ? t("blog.articlesBy", { name: author.name }) : undefined),
    alternates: buildAlternates(authorHref(slug), t.locale),
  });
}

export default async function AuthorPage({ params }: PageProps) {
  return <AuthorPosts slug={(await params).slug} page={1} />;
}
