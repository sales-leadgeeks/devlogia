import Link from "next/link";

import { PageNav, PostList } from "@/components/blog/post-list";
import { SearchForm } from "@/components/blog/search-form";
import { buttonVariants } from "@/components/ui/button";
import { getTranslator } from "@/i18n/server";
import { archiveHref, tagHref } from "@/lib/blog/links";
import { listArchiveMonths, listPosts, listSeries, listTags } from "@/lib/blog/queries";
import { siteConfig } from "@/lib/seo";

const TOPICS = 12;
const MONTHS = 6;

/** The journal: `/blog` and its later pages. */
export async function BlogIndex({ page }: { readonly page: number }) {
  const t = await getTranslator();
  const [{ posts, pageCount }, tags, months, series] = await Promise.all([
    listPosts({}, page, t.locale),
    listTags(),
    listArchiveMonths(),
    listSeries(),
  ]);
  const topics = [...tags].sort((a, b) => b.count - a.count).slice(0, TOPICS);

  return (
    <div className="space-y-12 lg:space-y-16">
      <header className="grid items-end gap-8 border-b border-border/70 pb-10 lg:grid-cols-[minmax(0,1fr)_26rem] lg:pb-14">
        <div className="space-y-5">
          <p className="flex items-center gap-3 text-xs font-semibold uppercase tracking-[0.22em] text-primary">
            <span className="h-px w-8 bg-primary" aria-hidden="true" />
            {t("blog.eyebrow", { site: siteConfig.name })}
          </p>
          <h1 className="text-balance max-w-4xl text-4xl font-semibold leading-[1.02] tracking-[-0.045em] sm:text-6xl lg:text-7xl">
            {t("blog.title")}
          </h1>
        </div>
        <div className="space-y-4">
          <p className="text-base leading-7 text-muted-foreground">
            {t("blog.description")}
          </p>
          <SearchForm t={t} />
          <Link href={t.href("/blog/saved")} className={buttonVariants({ variant: "outline", size: "sm" })}>
            {t("blog.saved")}
          </Link>
        </div>
      </header>

      <PostList
        t={t}
        posts={posts}
        hasFeatured={page === 1}
        emptyText={t("blog.empty")}
      />
      <PageNav t={t} base="/blog" page={page} pageCount={pageCount} />

      <div className="grid gap-10 border-t border-border/70 pt-10 lg:grid-cols-[1.4fr_1fr]">
        {topics.length > 0 ? (
          <section aria-labelledby="topics" className="space-y-4">
            <h2 id="topics" className="text-xl font-semibold tracking-tight">
              {t("blog.topics")}
            </h2>
            <ul className="flex flex-wrap gap-2">
              {topics.map((tag) => (
                <li key={tag.slug}>
                  <Link
                    href={t.href(tagHref(tag.slug))}
                    className="inline-block rounded-full border border-border px-3.5 py-1.5 text-xs font-medium transition hover:border-foreground hover:no-underline"
                  >
                    {tag.name}
                  </Link>
                </li>
              ))}
            </ul>
            <p className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
              <Link href={t.href("/blog/tags")} className="font-medium text-primary underline-offset-4 hover:underline">{t("blog.allTopics")}</Link>
              {series.length > 0 ? <Link href={t.href("/blog/series")} className="font-medium text-primary underline-offset-4 hover:underline">{t("blog.series")}</Link> : null}
            </p>
          </section>
        ) : null}
        {months.length > 0 ? (
          <section aria-labelledby="archive" className="space-y-4">
            <h2 id="archive" className="text-xl font-semibold tracking-tight">
              {t("blog.archive")}
            </h2>
            <ul className="grid gap-2 text-sm sm:grid-cols-2">
              {months.slice(0, MONTHS).map((month) => (
                <li key={archiveHref(month)}>
                  <Link href={t.href(archiveHref(month))}>{t.month(month.year, month.month)}</Link>{" "}
                  <span className="text-muted-foreground">({month.count})</span>
                </li>
              ))}
            </ul>
            <p className="text-sm">
              <Link href={t.href("/blog/archive")} className="font-medium text-primary underline-offset-4 hover:underline">{t("blog.allMonths")}</Link>
            </p>
          </section>
        ) : null}
      </div>
    </div>
  );
}
