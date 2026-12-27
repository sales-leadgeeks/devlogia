"use client";

import Link from "next/link";
import { useEffect, useMemo } from "react";

import { OfflineArticles } from "@/components/blog/offline-articles";
import { BookmarkButton } from "@/components/blog/bookmark-button";
import { Button } from "@/components/ui/button";
import { useTranslator } from "@/i18n/client";
import { postHref } from "@/lib/blog/links";
import { fetchJson } from "@/lib/client/fetch-json";
import { useAsyncData } from "@/lib/hooks/use-async-data";
import { useIsHydrated } from "@/lib/hooks/use-is-hydrated";
import { listOffline, forgetOffline } from "@/lib/offline";
import { useSavedPosts } from "@/lib/hooks/use-saved-posts";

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
  const t = useTranslator();
  const isHydrated = useIsHydrated();
  const { savedIds } = useSavedPosts();
  const ids = savedIds.join(",");

  const load = useMemo(
    () =>
      isHydrated
        ? async (signal: AbortSignal) =>
            (await fetchJson<{ bookmarks: SavedPost[] }>(`/api/bookmarks?${new URLSearchParams({ ids, locale: t.locale })}`, { signal })).bookmarks
        : null,
    [ids, isHydrated, t.locale],
  );
  const { data, error, reload } = useAsyncData(load);

  useEffect(() => {
    if (data) {
      // What is no longer on the list, or no longer public, does not stay on this device either.
      const shown = new Set(data.map(({ postId }) => postId));
      forgetOffline((id) => !shown.has(id)).catch(() => undefined);
    }
  }, [data]);

  if (error && !data) {
    return listOffline().length > 0 ? (
      <OfflineArticles />
    ) : (
      <div role="alert" className="space-y-4 rounded-2xl border border-border p-8 text-center text-sm">
        <p>{t("saved.failed")}</p>
        <Button type="button" variant="outline" onClick={reload}>
          {t("tryAgain")}
        </Button>
      </div>
    );
  }
  if (!data) {
    return (
      <div role="status" className="space-y-4">
        <span className="sr-only">{t("saved.loading")}</span>
        <div className="h-28 animate-pulse rounded-2xl bg-muted" />
        <div className="h-28 animate-pulse rounded-2xl bg-muted" />
      </div>
    );
  }
  if (data.length === 0) {
    return (
      <div className="space-y-5 rounded-2xl border border-dashed border-border px-6 py-14 text-center">
        <p className="text-lg font-semibold">{t("saved.empty")}</p>
        <p className="text-sm text-muted-foreground">{t("saved.emptyHint")}</p>
        <Button asChild>
          <Link href={t.href("/blog")}>{t("saved.browse")}</Link>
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
              <Link href={t.href(postHref(post.slug))} className="hover:text-primary hover:no-underline">
                {post.title}
              </Link>
            </h2>
            {post.summary ? <p className="line-clamp-2 text-sm leading-6 text-muted-foreground">{post.summary}</p> : null}
            {post.publishedAt ? <p className="text-xs text-muted-foreground">{t.date(post.publishedAt)}</p> : null}
          </div>
          <BookmarkButton postId={postId} postTitle={post.title} slug={post.slug} className="shrink-0" />
        </li>
      ))}
    </ul>
  );
}
