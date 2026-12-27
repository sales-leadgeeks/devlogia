import type { Metadata } from "next";
import Link from "next/link";

import { Breadcrumbs } from "@/components/blog/breadcrumbs";
import { ListHeader } from "@/components/blog/list-header";
import { getTranslator } from "@/i18n/server";
import { tagHref } from "@/lib/blog/links";
import { listTags } from "@/lib/blog/queries";
import { buildAlternates, buildMetadata } from "@/lib/seo";

export const revalidate = 300;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslator();
  return buildMetadata({ title: t("blog.topicsTitle"), description: t("blog.topicsDescription"), alternates: buildAlternates("/blog/tags", t.locale) });
}

export default async function TagIndexPage() {
  const t = await getTranslator();
  const tags = await listTags();
  const groups = new Map<string, typeof tags>();
  for (const tag of tags) {
    const letter = tag.name.normalize("NFD").charAt(0).toUpperCase();
    const key = /\p{L}/u.test(letter) ? letter : "#";
    groups.set(key, [...(groups.get(key) ?? []), tag]);
  }

  return (
    <div className="space-y-10">
      <Breadcrumbs t={t} items={[{ name: t("blog.name"), path: "/blog" }, { name: t("blog.topicsTitle"), path: "/blog/tags" }]} />
      <ListHeader eyebrow={t("blog.name")} title={t("blog.topicsTitle")}>
        {tags.length > 0 ? t.count("blog.topicsIntro", tags.length) : t("blog.noTopics")}
      </ListHeader>
      <div className="grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
        {[...groups].map(([letter, entries]) => (
          <section key={letter} aria-label={letter} className="space-y-3">
            <h2 className="text-lg font-semibold">{letter}</h2>
            <ul className="space-y-2 text-sm">
              {entries.map((tag) => (
                <li key={tag.slug}>
                  <Link href={t.href(tagHref(tag.slug))}>{tag.name}</Link> <span className="text-muted-foreground">({tag.count})</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
