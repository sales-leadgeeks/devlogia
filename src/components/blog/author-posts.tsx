import { notFound } from "next/navigation";

import { Avatar } from "@/components/blog/avatar";
import { Breadcrumbs } from "@/components/blog/breadcrumbs";
import { PageNav, PostList } from "@/components/blog/post-list";
import { JsonLd } from "@/components/json-ld";
import { getTranslator } from "@/i18n/server";
import { authorHref } from "@/lib/blog/links";
import { getAuthor, listPosts } from "@/lib/blog/queries";
import { siteConfig } from "@/lib/seo";

export async function AuthorPosts({ slug, page }: { readonly slug: string; readonly page: number }) {
  const t = await getTranslator();
  const [author, { posts, total, pageCount }] = await Promise.all([getAuthor(slug), listPosts({ author: slug }, page, t.locale)]);
  if (!author || posts.length === 0) {
    notFound();
  }

  const url = `${siteConfig.url}${authorHref(slug)}`;
  return (
    <div className="space-y-10">
      <Breadcrumbs t={t} items={[{ name: t("blog.name"), path: "/blog" }, { name: author.name, path: authorHref(slug) }]} />
      <header className="flex flex-col gap-6 border-b border-border/70 pb-8 sm:flex-row sm:items-center">
        <Avatar name={author.name} url={author.avatarUrl} size={96} />
        <div className="space-y-3">
          <h1 className="text-4xl font-semibold tracking-[-0.04em] sm:text-5xl">{author.name}</h1>
          {author.bio ? <p className="max-w-2xl text-base leading-7 text-muted-foreground">{author.bio}</p> : null}
          <p className="flex flex-wrap gap-x-4 text-sm text-muted-foreground">
            <span>{t.count("blog.articles", total)}</span>
            {author.websiteUrl ? (
              <a href={author.websiteUrl} rel="me noopener" className="text-foreground underline underline-offset-4">
                {new URL(author.websiteUrl).host}
              </a>
            ) : null}
          </p>
        </div>
      </header>
      <PostList t={t} posts={posts} emptyText="" />
      <PageNav t={t} base={authorHref(slug)} page={page} pageCount={pageCount} />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "ProfilePage",
          mainEntity: { "@type": "Person", name: author.name, url, ...(author.bio ? { description: author.bio } : {}) },
        }}
      />
    </div>
  );
}
