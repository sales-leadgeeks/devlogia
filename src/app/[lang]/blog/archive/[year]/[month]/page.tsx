import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Breadcrumbs } from "@/components/blog/breadcrumbs";
import { ListHeader } from "@/components/blog/list-header";
import { PostList } from "@/components/blog/post-list";
import { getTranslator } from "@/i18n/server";
import { archiveHref } from "@/lib/blog/links";
import { listArchiveMonths, listPosts } from "@/lib/blog/queries";
import { buildAlternates, buildMetadata } from "@/lib/seo";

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
  const t = await getTranslator();
  const title = t.month(month.year, month.month);
  return buildMetadata({ title, description: t("blog.archiveMonth", { month: title }), alternates: buildAlternates(archiveHref(month), t.locale) });
}

export default async function ArchiveMonthPage({ params }: PageProps) {
  const month = await readMonth(params);
  const t = await getTranslator();
  const title = t.month(month.year, month.month);
  const { posts, total } = await listPosts({ month }, 1, t.locale, MAX_POSTS);
  if (total === 0) {
    notFound();
  }
  return (
    <div className="space-y-10">
      <Breadcrumbs
        t={t}
        items={[
          { name: t("blog.name"), path: "/blog" },
          { name: t("blog.archive"), path: "/blog/archive" },
          { name: title, path: archiveHref(month) },
        ]}
      />
      <ListHeader eyebrow={t("blog.archive")} title={title}>
        {t.count("blog.articles", total)}
      </ListHeader>
      <PostList t={t} posts={posts} emptyText="" />
    </div>
  );
}
