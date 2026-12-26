"use client";

import Link from "next/link";
import { useMemo } from "react";

import { BookmarkButton } from "@/components/blog/bookmark-button";
import { Button } from "@/components/ui/button";
import { postHref } from "@/lib/blog/links";
import { fetchJson } from "@/lib/client/fetch-json";
import { useAsyncData } from "@/lib/hooks/use-async-data";
import { useIsHydrated } from "@/lib/hooks/use-is-hydrated";
import { useSavedPosts } from "@/lib/hooks/use-saved-posts";
import { formatDate } from "@/lib/utils";

type SavedPost = {
  readonly postId: string;
  readonly post: {
    readonly slug: string;
    readonly title: string;
    readonly summary: string | null;
    readonly publishedAt: string | null;
  };
};

export function SavedPosts() {
  const isHydrated = useIsHydrated();
  const { savedIds } = useSavedPosts();
  const ids = savedIds.join(",");

  const load = useMemo(
    () =>
      isHydrated
        ? async (signal: AbortSignal) =>
            (await fetchJson<{ bookmarks: SavedPost[] }>(`/api/bookmarks?${new URLSearchParams({ ids })}`, { signal })).bookmarks
        : null,
    [ids, isHydrated],
  );
  const { data, error, reload } = useAsyncData(load);

  if (error && !data) {
    return (
      <div role="alert" className="space-y-4 rounded-2xl border border-border p-8 text-center text-sm">
        <p>Your saved articles could not be loaded.</p>
        <Button type="button" variant="outline" onClick={reload}>
          Try again
        </Button>
      </div>
    );
  }
  if (!data) {
    return (
      <div role="status" className="space-y-4">
        <span className="sr-only">Loading your saved articles</span>
        <div className="h-28 animate-pulse rounded-2xl bg-muted" />
        <div className="h-28 animate-pulse rounded-2xl bg-muted" />
      </div>
    );
  }
  if (data.length === 0) {
    return (
      <div className="space-y-5 rounded-2xl border border-dashed border-border px-6 py-14 text-center">
        <p className="text-lg font-semibold">Nothing saved yet</p>
        <p className="text-sm text-muted-foreground">Choose “Save article” below any article to find it here again.</p>
        <Button asChild>
          <Link href="/blog">Browse articles</Link>
        </Button>
      </div>
    );
  }
  return (
    <ul className="divide-y divide-border">
      {data.map(({ postId, post }) => (
        <li key={postId} className="flex flex-col gap-4 py-6 first:pt-0 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-2">
            <h2 className="text-xl font-semibold tracking-tight">
              <Link href={postHref(post.slug)} className="hover:text-primary hover:no-underline">
                {post.title}
              </Link>
            </h2>
            {post.summary ? <p className="line-clamp-2 text-sm leading-6 text-muted-foreground">{post.summary}</p> : null}
            {post.publishedAt ? <p className="text-xs text-muted-foreground">{formatDate(post.publishedAt)}</p> : null}
          </div>
          <BookmarkButton postId={postId} postTitle={post.title} className="shrink-0" />
        </li>
      ))}
    </ul>
  );
}
