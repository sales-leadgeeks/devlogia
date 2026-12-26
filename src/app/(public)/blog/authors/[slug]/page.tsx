import type { Metadata } from "next";

import { AuthorPosts } from "@/components/blog/author-posts";
import { authorHref } from "@/lib/blog/links";
import { getAuthor } from "@/lib/blog/queries";
import { buildMetadata, siteConfig } from "@/lib/seo";

export const revalidate = 300;

type PageProps = { readonly params: Promise<{ slug: string }> };

export const generateStaticParams = () => [];

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const author = await getAuthor(slug);
  return buildMetadata({
    title: author?.name ?? "Author not found",
    description: author?.bio ?? (author ? `Articles by ${author.name}.` : undefined),
    alternates: { canonical: `${siteConfig.url}${authorHref(slug)}` },
  });
}

export default async function AuthorPage({ params }: PageProps) {
  return <AuthorPosts slug={(await params).slug} page={1} />;
}
