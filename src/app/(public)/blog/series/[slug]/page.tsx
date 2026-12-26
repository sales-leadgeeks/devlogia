import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Breadcrumbs } from "@/components/blog/breadcrumbs";
import { ListHeader } from "@/components/blog/list-header";
import { minutesLabel } from "@/components/blog/post-list";
import { postHref, seriesHref } from "@/lib/blog/links";
import { getSeries } from "@/lib/blog/queries";
import { buildMetadata, siteConfig } from "@/lib/seo";
import { formatDate } from "@/lib/utils";

export const revalidate = 300;

type PageProps = { readonly params: Promise<{ slug: string }> };

export const generateStaticParams = () => [];

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const series = await getSeries(slug);
  return buildMetadata({
    title: series?.title ?? "Series not found",
    description: series?.description ?? undefined,
    alternates: { canonical: `${siteConfig.url}${seriesHref(slug)}` },
  });
}

export default async function SeriesPage({ params }: PageProps) {
  const series = await getSeries((await params).slug);
  if (!series) {
    notFound();
  }
  return (
    <div className="space-y-10">
      <Breadcrumbs
        items={[
          { name: "Journal", href: "/blog" },
          { name: "Series", href: "/blog/series" },
          { name: series.title, href: seriesHref(series.slug) },
        ]}
      />
      <ListHeader eyebrow={`Series, ${series.count} ${series.count === 1 ? "part" : "parts"}`} title={series.title}>
        {series.description}
      </ListHeader>
      <ol className="divide-y divide-border">
        {series.posts.map((post, index) => (
          <li key={post.id} className="grid gap-x-6 gap-y-2 py-6 sm:grid-cols-[3rem_minmax(0,1fr)]">
            <span aria-hidden="true" className="text-3xl font-semibold text-muted-foreground">
              {index + 1}
            </span>
            <div className="space-y-2">
              <h2 className="text-xl font-semibold tracking-tight">
                <Link href={postHref(post.slug)} className="hover:text-primary hover:no-underline">
                  {post.title}
                </Link>
              </h2>
              {post.summary ? <p className="max-w-3xl text-sm leading-6 text-muted-foreground">{post.summary}</p> : null}
              <p className="text-xs text-muted-foreground">
                {formatDate(post.publishedAt)} · {minutesLabel(post.minutes)}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
