import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getPage } from "@/lib/blog/queries";
import { renderMdx } from "@/lib/mdx";
import { plainText } from "@/lib/search/text";
import { buildMetadata, siteConfig } from "@/lib/seo";

export const revalidate = 300;

type PageProps = { readonly params: Promise<{ slug: string }> };

/** Rendered on the first visit and cached until somebody changes the page. */
export const generateStaticParams = () => [];

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const page = await getPage((await params).slug);
  if (!page) {
    return buildMetadata({ title: "Page not found" });
  }
  return buildMetadata({
    title: page.title,
    description: plainText(page.contentMdx).slice(0, 160),
    alternates: { canonical: `${siteConfig.url}/${page.slug}` },
  });
}

export default async function StaticPage({ params }: PageProps) {
  const page = await getPage((await params).slug);
  if (!page) {
    notFound();
  }

  return (
    <article className="mx-auto max-w-5xl">
      <header className="mb-12 border-b border-border/70 pb-10 sm:pb-14">
        <h1 className="text-balance break-words text-4xl font-semibold leading-tight tracking-[-0.04em] sm:text-6xl">
          {page.title}
        </h1>
      </header>
      <div className="prose prose-lg prose-neutral mx-auto max-w-3xl break-words prose-headings:scroll-mt-24 prose-headings:tracking-[-0.025em] prose-p:leading-8 dark:prose-invert">
        {await renderMdx(page.contentMdx, { images: page.images, title: page.title })}
      </div>
    </article>
  );
}
