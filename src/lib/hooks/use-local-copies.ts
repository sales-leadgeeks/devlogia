"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

export type LocalCopy<T> = { readonly key: string; readonly savedAt: string; readonly snapshot: T };

const NONE: readonly never[] = [];
const subscribeToNothing = () => () => {};

function readCopies<T>(prefix: string): ReadonlyArray<LocalCopy<T>> {
  try {
    return Object.keys(window.localStorage)
      .filter((key) => key === prefix || key.startsWith(`${prefix}::`))
      .flatMap((key) => {
        try {
          const { snapshot, autosavedAt } = JSON.parse(window.localStorage.getItem(key)!) as { snapshot: T; autosavedAt: string };
          return [{ key, savedAt: autosavedAt, snapshot }];
        } catch (error) {
          console.error("Ignoring an unreadable local copy", error);
          return [];
        }
      })
      .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  } catch {
    return NONE;
  }
}

/** Without telling anybody. For copies that are not worth a question. */
export const forgetCopy = (key: string) => write(key, null);

/** Private windows and full disks refuse storage. Then work goes on without a copy. */
function write<T>(key: string, snapshot: T | null) {
  try {
    if (snapshot === null) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, JSON.stringify({ snapshot, autosavedAt: new Date().toISOString() }));
    }
  } catch (error) {
    console.error("Could not update the local copy", error);
  }
}

function exists(key: string) {
  try {
    return window.localStorage.getItem(key) !== null;
  } catch {
    return false;
  }
}

/**
 * Keeps unsaved work in this browser and finds what earlier visits left behind.
 *
 * Every visit writes a copy of its own. So nothing that happens here, and no other tab, can remove
 * the copy of another visit: only `remove` does, when somebody has decided about it.
 *
 * @param prefix What is being edited. Copies are found again under the same prefix.
 * @param unsaved The work to keep, or null when everything is saved. Has to be stable between renders.
 */
export function useLocalCopies<T>(prefix: string, unsaved: T | null) {
  const [visit] = useState(() => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`);
  const ownKey = `${prefix}::${visit}`;

  // Read once, on first use in the browser. The server knows of no copies.
  const [readOnce] = useState(() => {
    let found: ReadonlyArray<LocalCopy<T>> | null = null;
    return () => (found ??= readCopies<T>(prefix));
  });
  const found = useSyncExternalStore<ReadonlyArray<LocalCopy<T>>>(subscribeToNothing, readOnce, () => NONE);
  const [removed, setRemoved] = useState<readonly string[]>([]);

  const lastKey = useRef(ownKey);
  useEffect(() => {
    if (lastKey.current !== ownKey) {
      // What was new has an address of its own now.
      write(lastKey.current, null);
      lastKey.current = ownKey;
    }
    write(ownKey, unsaved);
  }, [ownKey, unsaved]);

  // Only when the browser could not keep the work does leaving need a question.
  const hasUnsaved = unsaved !== null;
  useEffect(() => {
    if (!hasUnsaved) {
      return;
    }
    const warn = (event: BeforeUnloadEvent) => {
      if (!exists(lastKey.current)) {
        event.preventDefault();
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasUnsaved]);

  const remove = useCallback((key: string) => {
    write(key, null);
    setRemoved((keys) => [...keys, key]);
  }, []);
  /** Whether closing the page now would lose something. */
  const isKept = useCallback(() => exists(lastKey.current), []);
  /** Puts a second copy aside, before something else takes its place here. */
  const setAside = useCallback((snapshot: T) => write(`${prefix}::${Date.now().toString(36)}aside`, snapshot), [prefix]);
  /** For something that was deleted. */
  const removeAll = useCallback(() => readCopies<T>(prefix).forEach(({ key }) => write(key, null)), [prefix]);

  return { earlier: found.filter(({ key }) => !removed.includes(key)), remove, isKept, setAside, removeAll };
}
