import Link from "next/link";

import { postHref, seriesHref } from "@/lib/blog/links";
import type { PublicPost } from "@/lib/blog/queries";

type SeriesNavProps = { readonly series: NonNullable<PublicPost["series"]>; readonly currentSlug: string };

/** Where an article stands in its series, with the ways back and forth. */
export function SeriesNav({ series, currentSlug }: SeriesNavProps) {
  const index = series.parts.findIndex((part) => part.slug === currentSlug);
  const [previous, next] = [series.parts[index - 1], series.parts[index + 1]];

  return (
    <nav aria-label={`Series: ${series.title}`} className="rounded-2xl border border-border bg-card p-5 text-sm">
      <p className="text-xs text-muted-foreground">
        Part {index + 1} of {series.parts.length} in the series
      </p>
      <p className="mt-1 text-base font-semibold">
        <Link href={seriesHref(series.slug)}>{series.title}</Link>
      </p>
      <details className="mt-3">
        <summary className="cursor-pointer text-muted-foreground">All parts</summary>
        <ol className="mt-3 list-decimal space-y-2 pl-5">
          {series.parts.map((part) => (
            <li key={part.slug}>
              {part.slug === currentSlug ? (
                <span aria-current="page" className="font-medium">
                  {part.title}
                </span>
              ) : (
                <Link href={postHref(part.slug)}>{part.title}</Link>
              )}
            </li>
          ))}
        </ol>
      </details>
      {previous || next ? (
        <div className="mt-4 grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
          {previous ? (
            <Link href={postHref(previous.slug)} rel="prev">
              <span className="block text-xs text-muted-foreground">Previous part</span>
              {previous.title}
            </Link>
          ) : (
            <span />
          )}
          {next ? (
            <Link href={postHref(next.slug)} rel="next" className="sm:text-right">
              <span className="block text-xs text-muted-foreground">Next part</span>
              {next.title}
            </Link>
          ) : null}
        </div>
      ) : null}
    </nav>
  );
}
