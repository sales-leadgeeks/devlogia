"use client";

import { useCallback, useMemo } from "react";

import { useLocalStorageString } from "@/lib/hooks/use-local-storage-string";

const STORAGE_KEY = "devlogia_saved_bookmarks";

function parseIds(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

/** Post IDs this browser has saved. Readers have no account, so this is their reading list. */
export function useSavedPosts() {
  const [raw, setRaw] = useLocalStorageString(STORAGE_KEY, "[]");
  const savedIds = useMemo(() => parseIds(raw), [raw]);

  const setSaved = useCallback(
    (postId: string, saved: boolean) => {
      const others = parseIds(raw).filter((id) => id !== postId);
      setRaw(JSON.stringify(saved ? [...others, postId] : others));
    },
    [raw, setRaw],
  );

  return { savedIds, setSaved };
}
