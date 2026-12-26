import Link from "next/link";

import type { Translator } from "@/i18n/translate";
import { postHref, seriesHref } from "@/lib/blog/links";
import type { PublicPost } from "@/lib/blog/queries";

type SeriesNavProps = { readonly t: Translator; readonly series: NonNullable<PublicPost["series"]>; readonly currentSlug: string };

/** Where an article stands in its series, with the ways back and forth. */
export function SeriesNav({ t, series, currentSlug }: SeriesNavProps) {
  const index = series.parts.findIndex((part) => part.slug === currentSlug);
  const [previous, next] = [series.parts[index - 1], series.parts[index + 1]];

  return (
    <nav aria-label={t("post.seriesLabel", { title: series.title })} className="rounded-2xl border border-border bg-card p-5 text-sm">
      <p className="text-xs text-muted-foreground">
        {t("post.seriesPart", { part: index + 1, parts: series.parts.length })}
      </p>
      <p className="mt-1 text-base font-semibold">
        <Link href={t.href(seriesHref(series.slug))}>{series.title}</Link>
      </p>
      <details className="mt-3">
        <summary className="cursor-pointer text-muted-foreground">{t("post.allParts")}</summary>
        <ol className="mt-3 list-decimal space-y-2 pl-5">
          {series.parts.map((part) => (
            <li key={part.slug}>
              {part.slug === currentSlug ? (
                <span aria-current="page" className="font-medium">
                  {part.title}
                </span>
              ) : (
                <Link href={t.href(postHref(part.slug))}>{part.title}</Link>
              )}
            </li>
          ))}
        </ol>
      </details>
      {previous || next ? (
        <div className="mt-4 grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
          {previous ? (
            <Link href={t.href(postHref(previous.slug))} rel="prev">
              <span className="block text-xs text-muted-foreground">{t("post.previousPart")}</span>
              {previous.title}
            </Link>
          ) : (
            <span />
          )}
          {next ? (
            <Link href={t.href(postHref(next.slug))} rel="next" className="sm:text-right">
              <span className="block text-xs text-muted-foreground">{t("post.nextPart")}</span>
              {next.title}
            </Link>
          ) : null}
        </div>
      ) : null}
    </nav>
  );
}
