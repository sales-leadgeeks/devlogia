import Link from "next/link";

import { PostCard } from "@/components/blog/post-list";
import { buttonVariants } from "@/components/ui/button";
import type { LandingContent } from "@/content/landing";
import type { Translator } from "@/i18n/translate";
import type { PostCard as Post } from "@/lib/blog/queries";

type FeaturedArticlesProps = { readonly t: Translator; readonly content: LandingContent; readonly posts: readonly Post[] };

export function FeaturedArticles({ t, content, posts }: FeaturedArticlesProps) {
  if (posts.length === 0) {
    return null;
  }
  return (
    <section aria-labelledby="latest" className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h2 id="latest" className="text-3xl font-semibold tracking-[-0.03em] sm:text-4xl">
          {content.latest}
        </h2>
        <Link href={t.href("/blog")} className={buttonVariants({ variant: "outline" })}>
          {content.allArticles}
        </Link>
      </div>
      <ul className="grid gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
        {posts.map((post) => (
          <li key={post.id}>
            <PostCard t={t} post={post} />
          </li>
        ))}
      </ul>
    </section>
  );
}
