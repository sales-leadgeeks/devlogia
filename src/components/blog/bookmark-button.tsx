"use client";

import { useCallback, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { fetchJson } from "@/lib/client/fetch-json";
import { useAsyncData } from "@/lib/hooks/use-async-data";
import { useSavedPosts } from "@/lib/hooks/use-saved-posts";

type BookmarkButtonProps = {
  readonly postId: string;
  readonly postTitle?: string;
  readonly className?: string;
};

type BookmarksResponse = { bookmarks?: ReadonlyArray<{ postId: string }> };
type ToggleResponse = { bookmarked?: boolean; guest?: boolean };

export function BookmarkButton({ postId, postTitle, className }: BookmarkButtonProps) {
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

  async function handleToggleBookmark() {
    const wasBookmarked = isBookmarked;
    setIsSaving(true);
    setChoice(!wasBookmarked);

    try {
      const result = await fetchJson<ToggleResponse>("/api/bookmarks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postId }),
      });
      // Guests have nothing stored on the server, so this browser decides.
      const next = result.guest ? !wasBookmarked : (result.bookmarked ?? !wasBookmarked);
      setSaved(postId, next);
      setChoice(next);

      if (next) {
        toast.success("Saved to reading list!", {
          description: postTitle ? `"${postTitle}" is saved to your bookmarks.` : "Article saved.",
        });
      } else {
        toast.info("Removed from reading list.");
      }
    } catch (error) {
      console.error("Failed to sync bookmark with server", error);
      setChoice(wasBookmarked);
      toast.error("Could not update your reading list. Try again.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Button
      type="button"
      variant={isBookmarked ? "default" : "outline"}
      size="sm"
      disabled={isSaving}
      className={`h-8 rounded-full px-3 text-xs transition-colors ${className || ""}`}
      onClick={() => void handleToggleBookmark()}
      aria-label={isBookmarked ? "Remove from bookmarks" : "Save to bookmarks"}
    >
      <span className="mr-1.5" aria-hidden>
        {isBookmarked ? "🔖" : "📌"}
      </span>
      <span>{isBookmarked ? "Saved" : "Save article"}</span>
    </Button>
  );
}
