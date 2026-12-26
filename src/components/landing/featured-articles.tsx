import Link from "next/link";

import { CoverImage } from "@/components/blog/cover-image";
import type { PostCard } from "@/lib/blog/queries";
import { formatDate } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollReveal } from "@/components/ui/scroll-reveal";

type FeaturedArticlesProps = { readonly articles: readonly PostCard[] };

export function FeaturedArticles({ articles }: FeaturedArticlesProps) {
  if (articles.length === 0) {
    return null;
  }

  return (
    <section aria-labelledby="featured-articles-heading" className="space-y-8">
      <ScrollReveal direction="up">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">
              Fresh Perspectives
            </p>
            <h2 id="featured-articles-heading" className="text-3xl font-bold tracking-tight sm:text-4xl">
              Latest Technology & AI Articles
            </h2>
          </div>
          <Button asChild variant="outline" size="sm" className="rounded-full btn-interactive">
            <Link href="/blog">View All Articles →</Link>
          </Button>
        </div>
      </ScrollReveal>

      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {articles.map((post) => (
          <ScrollReveal key={post.id} direction="up">
            <article className="group interactive-card flex flex-col justify-between h-full rounded-2xl border border-border/80 bg-card p-6 shadow-sm hover:border-primary/40">
              <div className="space-y-4">
                {post.cover ? (
                  <CoverImage cover={post.cover} title={post.title} sizes="(min-width: 1024px) 26rem, (min-width: 640px) 45vw, 88vw" />
                ) : null}

                <div className="flex flex-wrap gap-1.5">
                  {post.tags.map((tag) => (
                    <Badge key={tag.slug} variant="info" className="text-[10px]">
                      #{tag.name}
                    </Badge>
                  ))}
                </div>

                <h3 className="text-xl font-bold leading-snug tracking-tight group-hover:text-primary transition-colors duration-200">
                  <Link href={`/blog/${post.slug}`} className="hover:no-underline">
                    {post.title}
                  </Link>
                </h3>

                {post.summary ? (
                  <p className="line-clamp-3 text-xs leading-relaxed text-muted-foreground">
                    {post.summary}
                  </p>
                ) : null}
              </div>

              <div className="mt-6 flex items-center justify-between border-t border-border/60 pt-4 text-xs">
                <span className="text-muted-foreground">
                  {formatDate(post.publishedAt)}
                </span>
                <Link href={`/blog/${post.slug}`} className="inline-flex items-center gap-1 font-semibold text-primary hover:underline">
                  <span>Read Article</span>
                  <span className="transition-transform duration-200 group-hover:translate-x-1" aria-hidden="true">→</span>
                </Link>
              </div>
            </article>
          </ScrollReveal>
        ))}
      </div>
    </section>
  );
}
