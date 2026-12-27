import Link from "next/link";

import { CoverImage } from "@/components/blog/cover-image";
import { buttonVariants } from "@/components/ui/button";
import { LOCALE_NAMES } from "@/i18n/config";
import type { Translator } from "@/i18n/translate";
import { archiveHrefOf, pageHref, postHref } from "@/lib/blog/links";
import type { PostCard as Post } from "@/lib/blog/queries";
import { cn } from "@/lib/utils";

/** The language, for screen readers and hyphenation, when it differs from the page around it. */
const langOf = (post: Post, t: Translator) => (post.locale === t.locale ? undefined : post.locale);

type PostProps = { readonly t: Translator; readonly post: Post };

function PostMeta({ t, post }: PostProps) {
  return (
    <p className="text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground">
      <Link href={t.href(archiveHrefOf(post.publishedAt))} className="hover:text-foreground">
        <time dateTime={post.publishedAt}>{t.date(post.publishedAt)}</time>
      </Link>{" "}
      · {t("blog.minutes", { minutes: post.minutes })}
      {post.locale === t.locale ? null : ` · ${t("blog.inLanguage", { language: LOCALE_NAMES[post.locale] })}`}
    </p>
  );
}

/** A post in a grid. The picture links to the post too, but only for the mouse: the title is the link. */
export function PostCard({ t, post, headingLevel: Heading = "h3" }: PostProps & { readonly headingLevel?: "h2" | "h3" }) {
  return (
    <article className="group flex h-full min-w-0 flex-col wrap-anywhere">
      <Link href={t.href(postHref(post.slug))} tabIndex={-1} aria-hidden="true" className="mb-5 block hover:no-underline">
        <CoverImage
          cover={post.cover}
          title={post.title}
          eyebrow={post.tags[0]?.name}
          sizes="(min-width: 1280px) 28rem, (min-width: 768px) 45vw, 92vw"
          isCompact
        />
      </Link>
      <PostMeta t={t} post={post} />
      <Heading className="mt-3 text-xl font-semibold leading-snug tracking-[-0.025em]">
        <Link lang={langOf(post, t)} href={t.href(postHref(post.slug))} className="transition hover:text-primary hover:no-underline">
          {post.title}
        </Link>
      </Heading>
      {post.summary ? <p lang={langOf(post, t)} className="mt-3 line-clamp-3 text-sm leading-6 text-muted-foreground">{post.summary}</p> : null}
    </article>
  );
}

function FeaturedPost({ t, post }: PostProps) {
  return (
    <article className="grid gap-6 lg:grid-cols-[1.15fr_0.85fr] lg:items-center">
      <Link href={t.href(postHref(post.slug))} tabIndex={-1} aria-hidden="true" className="block hover:no-underline">
        <CoverImage
          cover={post.cover}
          title={post.title}
          eyebrow={post.tags[0]?.name}
          sizes="(min-width: 1440px) 48rem, (min-width: 1024px) 55vw, 92vw"
          isPriority
          className="rounded-3xl"
        />
      </Link>
      <div className="min-w-0 space-y-5 wrap-anywhere lg:p-6">
        <PostMeta t={t} post={post} />
        <h2 className="text-balance text-3xl font-semibold leading-tight tracking-[-0.035em] sm:text-4xl">
          <Link lang={langOf(post, t)} href={t.href(postHref(post.slug))} className="hover:text-primary hover:no-underline">
            {post.title}
          </Link>
        </h2>
        {post.summary ? (
          <p lang={langOf(post, t)} className="text-base leading-7 text-muted-foreground">
            {post.summary}
          </p>
        ) : null}
      </div>
    </article>
  );
}

type PostListProps = {
  readonly t: Translator;
  readonly posts: readonly Post[];
  /** Shows the first post larger. */
  readonly hasFeatured?: boolean;
  readonly emptyText: string;
};

export function PostList({ t, posts, hasFeatured, emptyText }: PostListProps) {
  if (posts.length === 0) {
    return <p className="rounded-2xl border border-dashed border-border p-10 text-center text-muted-foreground">{emptyText}</p>;
  }
  const [first, ...others] = posts;
  const grid = hasFeatured ? others : posts;
  return (
    <div className="space-y-10">
      {hasFeatured ? <FeaturedPost t={t} post={first} /> : null}
      {grid.length > 0 ? (
        <div className={cn("grid gap-x-6 gap-y-10 md:grid-cols-2 xl:grid-cols-3", hasFeatured && "border-t border-border/70 pt-8")}>
          {grid.map((post) => (
            <PostCard key={post.id} t={t} post={post} headingLevel={hasFeatured ? "h3" : "h2"} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

type PageNavProps = { readonly t: Translator; /** Without the language. */ readonly base: string; readonly page: number; readonly pageCount: number };

export function PageNav({ t, base, page, pageCount }: PageNavProps) {
  if (pageCount <= 1) {
    return null;
  }
  const style = cn(buttonVariants({ variant: "outline", size: "lg" }), "rounded-full");
  return (
    <nav aria-label={t("nav.pagination")} className="flex items-center justify-between gap-4 border-t border-border/70 pt-8 text-sm">
      {page > 1 ? (
        <Link href={t.href(pageHref(base, page - 1))} rel="prev" className={style}>
          {t("blog.newer")}
        </Link>
      ) : (
        <span />
      )}
      <span className="text-muted-foreground">
        {t("blog.pageOf", { page, pages: pageCount })}
      </span>
      {page < pageCount ? (
        <Link href={t.href(pageHref(base, page + 1))} rel="next" className={style}>
          {t("blog.older")}
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}
