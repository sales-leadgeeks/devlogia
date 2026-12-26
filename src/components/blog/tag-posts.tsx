import { notFound } from "next/navigation";

import { Breadcrumbs } from "@/components/blog/breadcrumbs";
import { ListHeader } from "@/components/blog/list-header";
import { PageNav, PostList } from "@/components/blog/post-list";
import { getTranslator } from "@/i18n/server";
import { tagHref } from "@/lib/blog/links";
import { listPosts, listTags } from "@/lib/blog/queries";

export const findTag = async (slug: string) => (await listTags()).find((tag) => tag.slug === slug) ?? null;

/** Slugs in other scripts arrive percent-encoded. */
export function readTagSlug(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export async function TagPosts({ slug, page }: { readonly slug: string; readonly page: number }) {
  const t = await getTranslator();
  const [tag, { posts, pageCount, total }] = await Promise.all([findTag(slug), listPosts({ tag: slug }, page, t.locale)]);
  if (!tag || posts.length === 0) {
    notFound();
  }
  return (
    <div className="space-y-10">
      <Breadcrumbs
        t={t}
        items={[
          { name: t("blog.name"), path: "/blog" },
          { name: t("blog.topicsTitle"), path: "/blog/tags" },
          { name: tag.name, path: tagHref(tag.slug) },
        ]}
      />
      <ListHeader eyebrow={t("blog.topic")} title={tag.name}>
        {t.count("blog.articles", total)}
      </ListHeader>
      <PostList t={t} posts={posts} emptyText="" />
      <PageNav t={t} base={tagHref(tag.slug)} page={page} pageCount={pageCount} />
    </div>
  );
}
