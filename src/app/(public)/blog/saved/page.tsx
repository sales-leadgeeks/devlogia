import type { Metadata } from "next";

import { Breadcrumbs } from "@/components/blog/breadcrumbs";
import { ListHeader } from "@/components/blog/list-header";
import { SavedPosts } from "@/components/blog/saved-posts";
import { buildMetadata, siteConfig } from "@/lib/seo";

export const metadata: Metadata = {
  ...buildMetadata({ title: "Saved articles", alternates: { canonical: `${siteConfig.url}/blog/saved` } }),
  robots: { index: false, follow: true },
};

export default function SavedArticlesPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <Breadcrumbs items={[{ name: "Journal", href: "/blog" }, { name: "Saved articles", href: "/blog/saved" }]} />
      <ListHeader eyebrow="Your reading list" title="Saved articles">
        Articles you saved for later. Without an account the list stays in this browser.
      </ListHeader>
      <SavedPosts />
    </div>
  );
}
