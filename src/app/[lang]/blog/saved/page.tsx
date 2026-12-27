import type { Metadata } from "next";

import { Breadcrumbs } from "@/components/blog/breadcrumbs";
import { ListHeader } from "@/components/blog/list-header";
import { SavedPosts } from "@/components/blog/saved-posts";
import { getTranslator } from "@/i18n/server";
import { buildAlternates, buildMetadata } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslator();
  return {
    ...buildMetadata({ title: t("saved.title"), alternates: buildAlternates("/blog/saved", t.locale) }),
    robots: { index: false, follow: true },
  };
}

export default async function SavedArticlesPage() {
  const t = await getTranslator();
  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <Breadcrumbs t={t} items={[{ name: t("blog.name"), path: "/blog" }, { name: t("saved.title"), path: "/blog/saved" }]} />
      <ListHeader eyebrow={t("saved.eyebrow")} title={t("saved.title")}>
        {t("saved.intro")}
      </ListHeader>
      <SavedPosts />
    </div>
  );
}
