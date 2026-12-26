"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import {
  changedFields,
  EMPTY_POST,
  hasUnsavedChanges,
  rebase,
  toEditorPost,
  toPayload,
} from "@/components/editor/lib/document";
import type { EditorConflict, EditorPost, PersistedDraft, SaveState } from "@/components/editor/types";
import { ApiError, fetchJson } from "@/lib/client/fetch-json";
import type { ContentKind, LifecycleAction } from "@/lib/cms/lifecycle";

const AUTOSAVE_DELAY_MS = 1500;
const RETRY_DELAY_MS = 15_000;

/**
 * Saving any other status has consequences: it changes the live site or takes an approval away.
 * There it takes a click, and until then the changes wait in this browser.
 */
const AUTOSAVED_STATUSES: readonly EditorPost["status"][] = ["DRAFT", "IN_REVIEW", "CHANGES_REQUESTED"];

export type EditorTransition = {
  readonly action: LifecycleAction;
  readonly publishedAt?: string | null;
  readonly override?: boolean;
  readonly feedback?: string;
};

export type PersistOptions = {
  readonly reason: "autosave" | "manual";
  readonly transition?: EditorTransition;
};

const subscribeToNothing = () => () => {};
const storageKey = (kind: ContentKind, id: string | null) =>
  kind === "post" ? `devlogia-editor-${id ?? "new"}` : `devlogia-editor-page-${id ?? "new"}`;

/** Reads the key once, on first use in the browser, and keeps returning that value. */
function createDraftReader(key: string) {
  let cached: { readonly value: string | null } | null = null;
  return () => {
    cached ??= { value: window.localStorage.getItem(key) };
    return cached.value;
  };
}

function parsePersistedDraft(raw: string | null): PersistedDraft | null {
  if (!raw) {
    return null;
  }
  try {
    const { snapshot, autosavedAt } = JSON.parse(raw) as PersistedDraft;
    return { snapshot: { ...EMPTY_POST, ...snapshot }, autosavedAt };
  } catch (error) {
    console.error("Ignoring an unreadable local draft", error);
    return null;
  }
}

/** Private windows and full disks refuse storage. Editing goes on without the local copy. */
function writeStorage(key: string, draft: PersistedDraft | null) {
  try {
    if (draft) {
      window.localStorage.setItem(key, JSON.stringify(draft));
    } else {
      window.localStorage.removeItem(key);
    }
  } catch (error) {
    console.error("Could not update the local draft", error);
  }
}

function describeFailure(error: unknown): SaveState {
  if (error instanceof ApiError && error.status < 500) {
    return { status: "error", message: error.message, canRetry: false };
  }
  return { status: "error", message: "Could not reach the server. Your changes are kept in this browser.", canRetry: true };
}

type UseEditorDraftOptions = {
  readonly kind: ContentKind;
  readonly initialPost?: EditorPost;
  readonly isReadOnly: boolean;
  /** Called once a new post or page has an address of its own. */
  readonly onCreated: (post: EditorPost) => void;
};

export function useEditorDraft({ kind, initialPost, isReadOnly, onCreated }: UseEditorDraftOptions) {
  const [post, setPost] = useState<EditorPost>(initialPost ?? EMPTY_POST);
  const [saved, setSaved] = useState<EditorPost>(initialPost ?? EMPTY_POST);
  const [saveState, setSaveState] = useState<SaveState>({ status: "idle" });
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(initialPost?.updatedAt ?? null);
  const [conflict, setConflict] = useState<EditorConflict | null>(null);

  // What requests read. State would be the one of the render that started them.
  const latest = useRef({ post, saved });
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const commit = useCallback((next: { post: EditorPost; saved?: EditorPost }) => {
    latest.current = { post: next.post, saved: next.saved ?? latest.current.saved };
    setPost(latest.current.post);
    setSaved(latest.current.saved);
  }, []);

  const [readStoredDraft] = useState(() => createDraftReader(storageKey(kind, initialPost?.id ?? null)));
  const storedDraft = useSyncExternalStore(subscribeToNothing, readStoredDraft, () => null);
  const [isRestoreHandled, setIsRestoreHandled] = useState(false);
  const pendingRestore = useMemo(() => {
    const draft = isRestoreHandled || isReadOnly ? null : parsePersistedDraft(storedDraft);
    const hasNews = draft && changedFields(kind, draft.snapshot, initialPost ?? EMPTY_POST).length > 0;
    return hasNews ? draft : null;
  }, [initialPost, isReadOnly, isRestoreHandled, kind, storedDraft]);

  const isDirty = hasUnsavedChanges(kind, post, saved);

  // The copy from an earlier visit stays until somebody decided what to do with it.
  useEffect(() => {
    if (!pendingRestore && !isReadOnly) {
      const draft = isDirty ? { snapshot: post, autosavedAt: new Date().toISOString() } : null;
      writeStorage(storageKey(kind, post.id), draft);
    }
  }, [isDirty, isReadOnly, kind, pendingRestore, post]);

  /** Saves the current state, after any save that is still running. Rejects when it is not stored. */
  const persist = useCallback(
    ({ reason, transition }: PersistOptions): Promise<EditorPost> => {
      const save = async () => {
        const { post: sent, saved: base } = latest.current;
        if (reason === "autosave" && !hasUnsavedChanges(kind, sent, base)) {
          return sent;
        }

        setSaveState({ status: "saving" });
        try {
          const body = {
            ...toPayload(kind, sent, base),
            ...transition,
            // An untouched date is left out: sending the old one back could undo a schedule.
            publishedAt:
              transition?.publishedAt ?? (sent.publishedAt === base.publishedAt ? undefined : sent.publishedAt),
            revisionReason: reason,
            expectedUpdatedAt: sent.updatedAt ?? undefined,
          };
          const url = `/api/admin/${kind}s${sent.id ? `/${sent.id}` : ""}`;
          const response = await fetchJson<Record<ContentKind, Parameters<typeof toEditorPost>[0]>>(url, {
            method: sent.id ? "PATCH" : "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify(body),
          });

          const stored = toEditorPost(response[kind]);
          const next = rebase(kind, latest.current.post, sent, stored);
          commit({ post: next, saved: stored });
          setConflict(null);
          setIsRestoreHandled(true);
          setLastSavedAt(stored.updatedAt);
          setSaveState({ status: "saved" });
          if (!sent.id) {
            writeStorage(storageKey(kind, null), null);
            onCreated(stored);
          }
          return next;
        } catch (error) {
          const theirs = error instanceof ApiError && error.status === 409 ? readConflict(kind, error.body) : null;
          if (!theirs) {
            setSaveState(describeFailure(error));
          } else if (changedFields(kind, theirs, base).length === 0) {
            // Only the status moved on, for example because a reviewer decided. The text is safe.
            commit({ post: rebase(kind, latest.current.post, base, theirs), saved: theirs });
            setSaveState({ status: "idle" });
          } else {
            setConflict({ message: (error as ApiError).message, serverPost: theirs });
            setSaveState({ status: "conflict" });
          }
          throw error;
        }
      };

      const result = queue.current.then(save);
      queue.current = result.catch(() => {});
      return result;
    },
    [commit, kind, onCreated],
  );

  const canAutosave = !isReadOnly && isDirty && !conflict && AUTOSAVED_STATUSES.includes(post.status);
  const isSaving = saveState.status === "saving";
  const isRefused = saveState.status === "error" && !saveState.canRetry;
  const retryDelay = saveState.status === "error" ? RETRY_DELAY_MS : AUTOSAVE_DELAY_MS;

  useEffect(() => {
    if (!canAutosave || isSaving || isRefused) {
      return;
    }
    const autosave = () => void persist({ reason: "autosave" }).catch(() => {});
    const timer = setTimeout(autosave, retryDelay);
    window.addEventListener("online", autosave);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("online", autosave);
    };
  }, [canAutosave, isRefused, isSaving, persist, post, retryDelay]);

  const updateFields = useCallback(
    (fields: Partial<EditorPost>) => {
      commit({ post: { ...latest.current.post, ...fields } });
      // A new edit deserves a new attempt right away.
      setSaveState((current) => (current.status === "conflict" ? current : { status: "idle" }));
    },
    [commit],
  );

  const restoreLocalDraft = useCallback(() => {
    if (pendingRestore) {
      const { saved: base } = latest.current;
      const { snapshot } = pendingRestore;
      // The version it was based on stays, so newer changes by others show up as a conflict.
      const updatedAt = base.id ? (snapshot.updatedAt ?? base.updatedAt) : null;
      commit({ post: { ...snapshot, id: base.id, authorId: base.authorId, status: base.status, updatedAt } });
      setIsRestoreHandled(true);
    }
  }, [commit, pendingRestore]);

  const discardLocalDraft = useCallback(() => {
    writeStorage(storageKey(kind, latest.current.post.id), null);
    setIsRestoreHandled(true);
  }, [kind]);

  /** Goes on from the stored version with `fields` on top. Nothing is saved yet. */
  const resolveConflict = useCallback(
    (fields: Partial<EditorPost>) => {
      if (conflict) {
        commit({ post: { ...conflict.serverPost, ...fields }, saved: conflict.serverPost });
        setConflict(null);
        setSaveState({ status: "idle" });
      }
    },
    [commit, conflict],
  );

  /** Takes over a version the server just returned, for example after restoring a revision. */
  const replaceWith = useCallback(
    (stored: EditorPost) => {
      commit({ post: stored, saved: stored });
      setLastSavedAt(stored.updatedAt);
      setSaveState({ status: "saved" });
    },
    [commit],
  );

  const forgetLocalDraft = useCallback(() => writeStorage(storageKey(kind, latest.current.post.id), null), [kind]);

  return {
    post,
    saved,
    isDirty,
    isAutosaved: AUTOSAVED_STATUSES.includes(post.status),
    saveState,
    lastSavedAt,
    updateFields,
    persist,
    pendingRestore,
    restoreLocalDraft,
    discardLocalDraft,
    conflict,
    resolveConflict,
    replaceWith,
    forgetLocalDraft,
  };
}

function readConflict(kind: ContentKind, body: unknown): EditorPost | null {
  const record = (body as Partial<Record<ContentKind, Parameters<typeof toEditorPost>[0]>> | null)?.[kind];
  return record ? toEditorPost(record) : null;
}
