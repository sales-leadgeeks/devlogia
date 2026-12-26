import type { Metadata } from "next";
import Link from "next/link";

import { Breadcrumbs } from "@/components/blog/breadcrumbs";
import { ListHeader } from "@/components/blog/list-header";
import { tagHref } from "@/lib/blog/links";
import { listTags } from "@/lib/blog/queries";
import { buildMetadata, siteConfig } from "@/lib/seo";

export const revalidate = 300;

export const metadata: Metadata = buildMetadata({
  title: "Topics",
  description: "Everything the journal writes about, from A to Z.",
  alternates: { canonical: `${siteConfig.url}/blog/tags` },
});

export default async function TagIndexPage() {
  const tags = await listTags();
  const groups = new Map<string, typeof tags>();
  for (const tag of tags) {
    const letter = tag.name.normalize("NFD").charAt(0).toUpperCase();
    const key = /\p{L}/u.test(letter) ? letter : "#";
    groups.set(key, [...(groups.get(key) ?? []), tag]);
  }

  return (
    <div className="space-y-10">
      <Breadcrumbs items={[{ name: "Journal", href: "/blog" }, { name: "Topics", href: "/blog/tags" }]} />
      <ListHeader eyebrow="Journal" title="Topics">
        {tags.length > 0 ? `${tags.length} topics, from A to Z.` : "No topics yet."}
      </ListHeader>
      <div className="grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
        {[...groups].map(([letter, entries]) => (
          <section key={letter} aria-label={letter} className="space-y-3">
            <h2 className="text-lg font-semibold">{letter}</h2>
            <ul className="space-y-2 text-sm">
              {entries.map((tag) => (
                <li key={tag.slug}>
                  <Link href={tagHref(tag.slug)}>{tag.name}</Link> <span className="text-muted-foreground">({tag.count})</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
