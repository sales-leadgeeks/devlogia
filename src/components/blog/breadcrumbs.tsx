import Link from "next/link";

import { JsonLd } from "@/components/json-ld";
import { buildBreadcrumbJsonLd, siteConfig } from "@/lib/seo";

type Crumb = { readonly name: string; readonly href: string };

/** The way back, for readers and for search engines. The last entry is the page itself. */
export function Breadcrumbs({ items }: { readonly items: readonly Crumb[] }) {
  const trail = [{ name: "Home", href: "/" }, ...items];
  return (
    <>
      <nav aria-label="Breadcrumb" className="text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground">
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
