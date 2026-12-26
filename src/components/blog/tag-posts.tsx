import { notFound } from "next/navigation";

import { Breadcrumbs } from "@/components/blog/breadcrumbs";
import { ListHeader } from "@/components/blog/list-header";
import { PageNav, PostList } from "@/components/blog/post-list";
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
  const [tag, { posts, pageCount, total }] = await Promise.all([findTag(slug), listPosts({ tag: slug }, page)]);
  if (!tag || posts.length === 0) {
    notFound();
  }
  return (
    <div className="space-y-10">
      <Breadcrumbs
        items={[
          { name: "Journal", href: "/blog" },
          { name: "Topics", href: "/blog/tags" },
          { name: tag.name, href: tagHref(tag.slug) },
        ]}
      />
      <ListHeader eyebrow="Topic" title={tag.name}>
        {total} {total === 1 ? "article" : "articles"}
      </ListHeader>
      <PostList posts={posts} emptyText="" />
      <PageNav base={tagHref(tag.slug)} page={page} pageCount={pageCount} />
    </div>
  );
}
