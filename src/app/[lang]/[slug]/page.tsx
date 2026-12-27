import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { isSitePageSlug, sitePage } from "@/content/site-pages";
import { DEFAULT_LOCALE, type Locale } from "@/i18n/config";
import { getLocale, getTranslator } from "@/i18n/server";
import { getPage, type PublicPage } from "@/lib/blog/queries";
import { renderMdx } from "@/lib/mdx";
import { plainText } from "@/lib/search/text";
import { buildAlternates, buildMetadata } from "@/lib/seo";

export const revalidate = 300;

type PageProps = { readonly params: Promise<{ slug: string }> };
type Content = Pick<PublicPage, "title" | "contentMdx" | "images"> & { readonly isTemplate: boolean };

/** Rendered on the first visit and cached until somebody changes the page. */
export const generateStaticParams = () => [];

/** The page from the console, or the template for the pages that every site needs. */
async function load(slug: string, locale: Locale): Promise<Content | null> {
  const page = await getPage(slug);
  if (page) {
    return { ...page, isTemplate: false };
  }
  return isSitePageSlug(slug) ? { ...sitePage(slug, locale), images: [], isTemplate: true } : null;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const t = await getTranslator();
  const page = await load(slug, t.locale);
  if (!page) {
    return buildMetadata({ title: t("blog.notFound") });
  }
  return {
    ...buildMetadata({
      title: page.title,
      description: plainText(page.contentMdx).slice(0, 160),
      // Pages from the console exist once and are shown in every language.
      alternates: buildAlternates(`/${slug}`, t.locale, page.isTemplate ? undefined : [DEFAULT_LOCALE]),
    }),
    ...(page.isTemplate ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function StaticPage({ params }: PageProps) {
  const page = await load((await params).slug, await getLocale());
  if (!page) {
    notFound();
  }
  const t = await getTranslator();

  return (
    <article className="mx-auto max-w-5xl">
      <header className="mb-12 border-b border-border/70 pb-10 sm:pb-14">
        <h1 className="text-balance break-words text-4xl font-semibold leading-tight tracking-[-0.04em] sm:text-6xl">
          {page.title}
        </h1>
      </header>
      {page.isTemplate ? (
        <p role="note" className="mx-auto mb-10 max-w-3xl rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm leading-6">
          {t("legal.template")}
        </p>
      ) : null}
      <div className="prose prose-lg prose-neutral mx-auto max-w-3xl break-words prose-headings:scroll-mt-24 prose-headings:tracking-[-0.025em] prose-p:leading-8 dark:prose-invert">
        {await renderMdx(page.contentMdx, { images: page.images, title: page.title })}
      </div>
    </article>
  );
}
