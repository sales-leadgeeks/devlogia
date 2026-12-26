import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AudioArticlePlayer } from "@/components/blog/audio-player";
import { Avatar } from "@/components/blog/avatar";
import { BookmarkButton } from "@/components/blog/bookmark-button";
import { Breadcrumbs } from "@/components/blog/breadcrumbs";
import { CommentSection } from "@/components/blog/comment-section";
import { CoverImage } from "@/components/blog/cover-image";
import { PostReactions } from "@/components/blog/post-reactions";
import { SeriesNav } from "@/components/blog/series-nav";
import { TableOfContents } from "@/components/blog/table-of-contents";
import { FeedbackForm } from "@/components/feedback-form";
import { JsonLd } from "@/components/json-ld";
import { KeyHighlights } from "@/components/personalization/KeyHighlights";
import { PersonalizedFeedSection } from "@/components/personalization/PersonalizedFeedSection";
import { PostShareSection } from "@/components/post-share-section";
import { RelatedPosts } from "@/components/related-posts";
import { getLocale, getTranslator } from "@/i18n/server";
import { LOCALE_NAMES, localePath } from "@/i18n/config";
import { isAIEnabled } from "@/lib/ai/task";
import { authorHref, postHref, tagHref } from "@/lib/blog/links";
import { getPost, listPosts, listRelatedPosts } from "@/lib/blog/queries";
import { isEmailEnabled } from "@/lib/email/transport";
import { renderArticle } from "@/lib/mdx";
import { buildAlternates, buildBlogPostingJsonLd, buildMetadata, buildOgImageUrl, siteConfig } from "@/lib/seo";

export const revalidate = 300;

type PageProps = { readonly params: Promise<{ slug: string }> };

const ARTICLE_ID = "article-text";
/** The newest posts are built ahead. Older ones are rendered on the first visit and then cached. */
const PRERENDERED_POSTS = 50;

export const generateStaticParams = async () =>
  (await listPosts({}, 1, await getLocale(), PRERENDERED_POSTS)).posts.map(({ slug }) => ({ slug }));

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const t = await getTranslator();
  const post = await getPost((await params).slug, t.locale);
  if (!post) {
    return buildMetadata({ title: t("blog.notFound") });
  }

  const title = post.seoTitle || post.title;
  const description = post.seoDescription || post.summary || siteConfig.description;
  // A post without a translation is the same text under two addresses. The original one counts.
  const alternates = buildAlternates(postHref(post.slug), post.locale, post.locales);
  const url = post.canonicalUrl || `${siteConfig.url}${localePath(post.locale, postHref(post.slug))}`;
  const keywords = post.tags.map(({ name }) => name);
  const image = post.ogImageUrl || buildOgImageUrl({ title: post.title, slug: post.slug, tags: keywords, publishedAt: post.publishedAt });

  return buildMetadata({
    title,
    description,
    alternates: post.canonicalUrl ? { canonical: url } : alternates,
    openGraph: {
      title,
      description,
      url,
      type: "article",
      publishedTime: post.publishedAt,
      modifiedTime: post.updatedAt,
      tags: keywords,
      images: [{ url: image, width: 1200, height: 630, alt: title }],
    },
    twitter: { card: "summary_large_image", title, description, images: [image] },
    keywords,
  });
}

export default async function BlogPostPage({ params }: PageProps) {
  const t = await getTranslator();
  const post = await getPost((await params).slug, t.locale);
  if (!post) {
    notFound();
  }

  const [{ content, headings }, related] = await Promise.all([
    renderArticle(post.contentMdx, { images: post.images, title: post.title }),
    listRelatedPosts(post.id, 3, t.locale),
  ]);
  const shareUrl = `${siteConfig.url}${localePath(post.locale, postHref(post.slug))}`;
  const translations = post.locales.filter((locale) => locale !== post.locale);
  const lang = post.locale === t.locale ? undefined : post.locale;
  const author = post.author.name ?? siteConfig.author;
  const authorUrl = post.author.name && post.author.slug ? t.href(authorHref(post.author.slug)) : null;

  return (
    <article>
      <Breadcrumbs
        t={t}
        items={[
          { name: t("blog.name"), path: "/blog" },
          { name: post.title, path: postHref(post.slug) },
        ]}
      />

      <header className="mb-12 mt-8 grid gap-8 lg:grid-cols-[0.9fr_1.1fr] lg:items-center lg:gap-14">
        <div className="min-w-0 space-y-6">
          <h1 lang={lang} className="text-balance break-words text-4xl font-semibold leading-[1.05] tracking-[-0.04em] sm:text-5xl lg:text-6xl">
            {post.title}
          </h1>
          {post.summary ? <p lang={lang} className="max-w-2xl text-lg leading-8 text-muted-foreground">
              {post.summary}
            </p> : null}
          <div className="flex items-center gap-3 border-t border-border/70 pt-5 text-sm">
            <Avatar name={author} url={post.authorAvatarUrl} size={40} />
            <div>
              <p className="font-semibold">{authorUrl ? <Link href={authorUrl}>{author}</Link> : author}</p>
              <p className="text-muted-foreground">
                <time dateTime={post.publishedAt}>{t.date(post.publishedAt)}</time> ·{" "}
                {t("blog.minutes", { minutes: post.minutes })}
              </p>
            </div>
          </div>
          {lang ? (
            <p className="rounded-xl border border-border bg-muted/50 px-4 py-3 text-sm">
              {t("post.onlyIn", { language: LOCALE_NAMES[post.locale] })}
            </p>
          ) : null}
          {translations.map((locale) => (
            <p key={locale} className="text-sm">
              <Link href={localePath(locale, postHref(post.slug))} hrefLang={locale} className="underline underline-offset-4">
                {t("post.translated", { language: LOCALE_NAMES[locale] })}
              </Link>
            </p>
          ))}
          {post.tags.length > 0 ? (
            <ul aria-label={t("post.topics")} className="flex flex-wrap gap-2">
              {post.tags.map((tag) => (
                <li key={tag.slug}>
                  <Link
                    href={t.href(tagHref(tag.slug))}
                    className="inline-block rounded-full bg-muted px-3 py-1 text-xs font-medium text-muted-foreground hover:text-foreground hover:no-underline"
                  >
                    {tag.name}
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <CoverImage
          cover={post.cover}
          title={post.title}
          eyebrow={post.tags[0]?.name}
          sizes="(min-width: 1440px) 46rem, (min-width: 1024px) 52vw, 92vw"
          isPriority
          className="rounded-3xl"
        />
      </header>

      <div className="mx-auto grid max-w-6xl gap-10 border-t border-border/70 pt-10 lg:grid-cols-[minmax(0,47rem)_17rem] lg:gap-16">
        <div className="min-w-0">
          <div className="mb-10 space-y-4">
            <AudioArticlePlayer title={post.title} articleId={ARTICLE_ID} minutes={post.minutes} />
            {isAIEnabled() ? <KeyHighlights slug={post.slug} /> : null}
            {post.series ? <SeriesNav t={t} series={post.series} currentSlug={post.slug} /> : null}
            {headings.length > 2 ? (
              <details className="rounded-2xl border border-border bg-card px-4 py-3 lg:hidden">
                <summary className="cursor-pointer text-sm font-medium">{t("post.onThisPage")}</summary>
                <nav aria-label={t("post.onThisPage")} className="mt-3">
                  <TableOfContents headings={headings} />
                </nav>
              </details>
            ) : null}
          </div>
          <div
            id={ARTICLE_ID}
            lang={post.locale}
            className="prose prose-lg prose-neutral max-w-none break-words prose-headings:scroll-mt-24 prose-headings:tracking-[-0.025em] prose-p:leading-8 prose-a:text-primary prose-pre:rounded-2xl dark:prose-invert"
          >
            {content}
          </div>
          <div className="mt-12 border-t border-border/70 pt-10">
            <PostShareSection t={t} url={shareUrl} title={post.title}>
              <BookmarkButton postId={post.id} postTitle={post.title} />
            </PostShareSection>
          </div>
          {post.author.name && post.authorBio ? (
            <section aria-label={t("post.about")} className="mt-10 flex gap-4 rounded-2xl border border-border p-5">
              <Avatar name={author} url={post.authorAvatarUrl} size={56} />
              <div className="space-y-1.5 text-sm leading-6">
                <p className="font-semibold">{authorUrl ? <Link href={authorUrl}>{author}</Link> : author}</p>
                <p className="text-muted-foreground">{post.authorBio}</p>
              </div>
            </section>
          ) : null}
          <PostReactions postId={post.id} />
          <FeedbackForm slug={post.slug} />
          <CommentSection postId={post.id} canNotify={isEmailEnabled()} />
        </div>

        {headings.length > 0 ? (
          <nav
            aria-labelledby="on-this-page"
            className="hidden max-h-[calc(100dvh-9rem)] overflow-y-auto border-l border-border pl-5 lg:sticky lg:top-28 lg:block lg:self-start"
          >
            <h2 id="on-this-page" className="mb-4 text-sm font-semibold">
              {t("post.onThisPage")}
            </h2>
            <TableOfContents headings={headings} />
          </nav>
        ) : null}
      </div>

      <div className="mx-auto mt-14 max-w-6xl space-y-12">
        <RelatedPosts t={t} posts={related} />
        <PersonalizedFeedSection contextPostId={post.id} excludeIds={related.map(({ id }) => id)} />
      </div>
      <JsonLd
        id="blogposting-jsonld"
        data={buildBlogPostingJsonLd({
          title: post.title,
          description: post.summary ?? siteConfig.description,
          language: post.locale,
          url: shareUrl,
          publishedAt: post.publishedAt,
          updatedAt: post.updatedAt,
          keywords: post.tags.map(({ name }) => name),
          authorName: author,
          authorUrl: authorUrl ? `${siteConfig.url}${authorUrl}` : undefined,
          image: post.cover?.url,
        })}
      />
    </article>
  );
}
