import type { Metadata } from "next";
import Link from "next/link";

import { ListHeader } from "@/components/blog/list-header";
import { SearchForm } from "@/components/blog/search-form";
import { Button, buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { getTranslator } from "@/i18n/server";
import { postHref, tagHref } from "@/lib/blog/links";
import { listArchiveMonths, listTags } from "@/lib/blog/queries";
import { isDatabaseEnabled } from "@/lib/prisma";
import { searchPosts } from "@/lib/search/posts";
import type { TextPart } from "@/lib/search/text";
import { buildMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

type SearchPageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

async function readParams(searchParams: SearchPageProps["searchParams"]) {
  const params = await searchParams;
  const read = (name: string) => (typeof params[name] === "string" ? params[name].trim() : "");
  const year = /^\d{4}$/.test(read("year")) ? Number(read("year")) : undefined;
  return {
    query: read("q").slice(0, 200),
    tag: read("tag").slice(0, 120),
    year,
    sort: read("sort") === "newest" ? ("newest" as const) : ("relevance" as const),
    cursor: read("cursor") || null,
  };
}

export async function generateMetadata({ searchParams }: SearchPageProps): Promise<Metadata> {
  const t = await getTranslator();
  const { query } = await readParams(searchParams);
  return {
    ...buildMetadata({ title: query ? t("search.titleFor", { query }) : t("search"), description: t("search.description") }),
    // Every query would be a page of its own.
    robots: { index: false, follow: true },
  };
}

function Highlighted({ parts }: { readonly parts: readonly TextPart[] }) {
  return parts.map((part, index) =>
    part.isMatch ? (
      <mark key={index} className="rounded bg-primary/20 text-foreground">
        {part.text}
      </mark>
    ) : (
      part.text
    ),
  );
}

export default async function SearchPage({ searchParams }: SearchPageProps) {
  const t = await getTranslator();
  const params = await readParams(searchParams);
  const { query, tag, year, sort, cursor } = params;
  const [tags, months, found] = await Promise.all([
    listTags(),
    listArchiveMonths(),
    query && isDatabaseEnabled ? searchPosts({ query, tag, year, sort, cursor, limit: 10, locale: t.locale }) : null,
  ]);
  const years = [...new Set(months.map((month) => month.year))];
  const href = (changes: Record<string, string>) => {
    const all = { q: query, tag, year: year ? String(year) : "", sort: sort === "newest" ? sort : "", ...changes };
    return `${t.href("/search")}?${new URLSearchParams(Object.entries(all).filter(([, value]) => value))}`;
  };

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <ListHeader eyebrow={t("blog.name")} title={t("search")} />
      <SearchForm t={t} query={query} />

      {query ? (
        <form action={t.href("/search")} className="flex flex-wrap items-end gap-4" aria-label={t("search.filters")}>
          <input type="hidden" name="q" value={query} />
          <div className="space-y-1.5">
            <Label htmlFor="search-tag">{t("search.topic")}</Label>
            <Select id="search-tag" name="tag" defaultValue={tag} className="w-44">
              <option value="">{t("search.allTopics")}</option>
              {tags.map((entry) => (
                <option key={entry.slug} value={entry.slug}>
                  {entry.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="search-year">{t("search.year")}</Label>
            <Select id="search-year" name="year" defaultValue={year ?? ""} className="w-32">
              <option value="">{t("search.anyYear")}</option>
              {years.map((entry) => (
                <option key={entry}>{entry}</option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="search-sort">{t("search.order")}</Label>
            <Select id="search-sort" name="sort" defaultValue={sort} className="w-40">
              <option value="relevance">{t("search.best")}</option>
              <option value="newest">{t("search.newest")}</option>
            </Select>
          </div>
          <Button type="submit" variant="outline">
            {t("search.apply")}
          </Button>
        </form>
      ) : null}

      {!query ? (
        <section aria-labelledby="popular" className="space-y-4">
          <h2 id="popular" className="text-lg font-semibold">
            {t("search.start")}
          </h2>
          <ul className="flex flex-wrap gap-2">
            {[...tags]
              .sort((a, b) => b.count - a.count)
              .slice(0, 20)
              .map((entry) => (
                <li key={entry.slug}>
                  <Link href={t.href(tagHref(entry.slug))} className={buttonVariants({ variant: "outline", size: "sm" })}>
                    {entry.name}
                  </Link>
                </li>
              ))}
          </ul>
        </section>
      ) : null}

      {found ? (
        <section aria-label={t("search.results")} className="space-y-6">
          <p role="status" className="text-sm text-muted-foreground">
            {found.results.length === 0
              ? t("search.nothing", { query })
              : found.correctedQuery
                ? t("search.corrected", { query, corrected: found.correctedQuery })
                : t("search.resultsFor", { query })}
          </p>
          {found.results.length === 0 ? (
            <p className="text-sm">
              {t("search.hint")} {tag || year ? <Link href={href({ tag: "", year: "" })}>{t("search.dropFilters")}</Link> : null}
            </p>
          ) : null}
          <ol className="divide-y divide-border">
            {found.results.map((hit) => (
              <li key={hit.id} lang={hit.locale === t.locale ? undefined : hit.locale} className="space-y-2 py-6 first:pt-0">
                <h2 className="text-xl font-semibold tracking-tight">
                  <Link href={t.href(postHref(hit.slug))} className="hover:text-primary hover:no-underline">
                    <Highlighted parts={hit.titleParts} />
                  </Link>
                </h2>
                <p className="text-sm leading-6 text-muted-foreground">
                  <Highlighted parts={hit.snippet} />
                </p>
                <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                  {hit.publishedAt ? <time dateTime={hit.publishedAt}>{t.date(hit.publishedAt)}</time> : null}
                  {hit.tags.map((entry) => (
                    <Link key={entry.slug} href={t.href(tagHref(entry.slug))}>
                      {entry.name}
                    </Link>
                  ))}
                </p>
              </li>
            ))}
          </ol>
          {found.nextCursor ? (
            <Link href={href({ cursor: found.nextCursor })} rel="next" className={buttonVariants({ variant: "outline" })}>
              {t("search.more")}
            </Link>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
