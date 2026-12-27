"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useTranslator } from "@/i18n/client";
import { postHref } from "@/lib/blog/links";
import { fetchJson } from "@/lib/client/fetch-json";
import { useAsyncData } from "@/lib/hooks/use-async-data";
import { useSavedPosts } from "@/lib/hooks/use-saved-posts";
import { forgetOffline, keepOffline } from "@/lib/offline";
import { cn } from "@/lib/utils";

type BookmarkButtonProps = {
  readonly postId: string;
  readonly postTitle: string;
  readonly slug: string;
  readonly className?: string;
};

type BookmarksResponse = { bookmarks?: ReadonlyArray<{ postId: string }> };
type ToggleResponse = { bookmarked?: boolean; guest?: boolean };

export function BookmarkButton({ postId, postTitle, slug, className }: BookmarkButtonProps) {
  const t = useTranslator();
  const { savedIds, setSaved } = useSavedPosts();
  const [isSaving, setIsSaving] = useState(false);
  const [choice, setChoice] = useState<boolean | null>(null);

  // Signed-in readers may have saved the post on another device.
  const loadServerState = useCallback(
    async (signal: AbortSignal) => {
      const { bookmarks } = await fetchJson<BookmarksResponse>("/api/bookmarks", { signal });
      return (bookmarks ?? []).some((bookmark) => bookmark.postId === postId);
    },
    [postId],
  );
  const { data: savedOnServer } = useAsyncData(loadServerState);

  const isBookmarked = choice ?? (savedIds.includes(postId) || savedOnServer === true);

  const href = t.href(postHref(slug));
  useEffect(() => {
    if (isBookmarked && !isSaving) {
      // Without storage or connection the article is still on the list, which is what was asked for.
      keepOffline({ postId, href, title: postTitle }, t.locale).catch(() => undefined);
    }
  }, [href, isBookmarked, isSaving, postId, postTitle, t.locale]);

  async function handleToggleBookmark() {
    const wasBookmarked = isBookmarked;
    setIsSaving(true);
    // Before the request, because the button says "Saved" from now on, and people leave the page.
    setChoice(!wasBookmarked);
    setSaved(postId, !wasBookmarked);

    try {
      const result = await fetchJson<ToggleResponse>("/api/bookmarks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postId }),
        keepalive: true,
      });
      // Guests have nothing stored on the server, so this browser decides.
      const next = result.guest ? !wasBookmarked : (result.bookmarked ?? !wasBookmarked);
      setSaved(postId, next);
      setChoice(next);

      if (next) {
        toast.success(t("post.savedToast"), { description: postTitle });
      } else {
        toast.info(t("post.removedToast"));
        forgetOffline((id) => id === postId).catch(() => undefined);
      }
    } catch {
      setChoice(wasBookmarked);
      setSaved(postId, wasBookmarked);
      toast.error(t("post.saveFailed"));
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Button
      type="button"
      variant={isBookmarked ? "default" : "outline"}
      disabled={isSaving}
      aria-label={isBookmarked ? `${t("post.saved")}${t("post.unsave", { title: postTitle })}` : undefined}
      className={className}
      onClick={() => void handleToggleBookmark()}
    >
      <svg aria-hidden="true" viewBox="0 0 16 16" className={cn("mr-2 size-4 stroke-current", isBookmarked ? "fill-current" : "fill-none")} strokeWidth="1.5">
        <path d="M4 2.5h8v11l-4-3-4 3z" strokeLinejoin="round" />
      </svg>
      {t(isBookmarked ? "post.saved" : "post.save")}
    </Button>
  );
}
