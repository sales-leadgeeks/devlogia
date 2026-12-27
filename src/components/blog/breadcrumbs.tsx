import Link from "next/link";

import { JsonLd } from "@/components/json-ld";
import type { Translator } from "@/i18n/translate";
import { buildBreadcrumbJsonLd, siteConfig } from "@/lib/seo";

/** `path` has no language. */
type Crumb = { readonly name: string; readonly path: string };

type BreadcrumbsProps = { readonly t: Translator; readonly items: readonly Crumb[] };

/** The way back, for readers and for search engines. The last entry is the page itself. */
export function Breadcrumbs({ t, items }: BreadcrumbsProps) {
  const trail = [{ name: t("home"), path: "/" }, ...items].map(({ name, path }) => ({ name, href: t.href(path) }));
  return (
    <>
      <nav aria-label={t("nav.breadcrumb")} className="text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground">
        <ol className="flex flex-wrap items-center gap-2">
          {trail.map(({ name, href }, index) => (
            <li key={href} className="flex min-w-0 items-center gap-2">
              {index > 0 ? (
                <span aria-hidden="true" className="text-border">
                  /
                </span>
              ) : null}
              {index === trail.length - 1 ? (
                <span aria-current="page" className="max-w-64 truncate text-foreground">
                  {name}
                </span>
              ) : (
                <Link href={href} className="hover:text-foreground">
                  {name}
                </Link>
              )}
            </li>
          ))}
        </ol>
      </nav>
      <JsonLd data={buildBreadcrumbJsonLd(trail.map(({ name, href }) => ({ name, url: `${siteConfig.url}${href === "/" ? "" : href}` })))} />
    </>
  );
}
