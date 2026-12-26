import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Breadcrumbs } from "@/components/blog/breadcrumbs";
import { ListHeader } from "@/components/blog/list-header";
import { PostList } from "@/components/blog/post-list";
import { archiveHref, archiveLabel } from "@/lib/blog/links";
import { listArchiveMonths, listPosts } from "@/lib/blog/queries";
import { buildMetadata, siteConfig } from "@/lib/seo";

export const revalidate = 300;

type PageProps = { readonly params: Promise<{ year: string; month: string }> };

/** More than anybody publishes in a month, and still a page a browser can show. */
const MAX_POSTS = 200;

export const generateStaticParams = async () =>
  (await listArchiveMonths()).map(({ year, month }) => ({ year: String(year), month: String(month).padStart(2, "0") }));

async function readMonth(params: PageProps["params"]) {
  const { year, month } = await params;
  if (!/^\d{4}$/.test(year) || !/^(0[1-9]|1[0-2])$/.test(month)) {
    notFound();
  }
  return { year: Number(year), month: Number(month) };
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const month = await readMonth(params);
  return buildMetadata({
    title: archiveLabel(month),
    description: `Articles published in ${archiveLabel(month)}.`,
    alternates: { canonical: `${siteConfig.url}${archiveHref(month)}` },
  });
}

export default async function ArchiveMonthPage({ params }: PageProps) {
  const month = await readMonth(params);
  const { posts, total } = await listPosts({ month }, 1, MAX_POSTS);
  if (total === 0) {
    notFound();
  }
  return (
    <div className="space-y-10">
      <Breadcrumbs
        items={[
          { name: "Journal", href: "/blog" },
          { name: "Archive", href: "/blog/archive" },
          { name: archiveLabel(month), href: archiveHref(month) },
        ]}
      />
      <ListHeader eyebrow="Archive" title={archiveLabel(month)}>
        {total} {total === 1 ? "article" : "articles"}
      </ListHeader>
      <PostList posts={posts} emptyText="" />
    </div>
  );
}
