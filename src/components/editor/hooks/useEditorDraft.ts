"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  changedFields,
  EMPTY_POST,
  hasUnsavedChanges,
  rebase,
  toEditorPost,
  toPayload,
} from "@/components/editor/lib/document";
import type { EditorConflict, EditorPost, SaveState } from "@/components/editor/types";
import { ApiError, fetchJson } from "@/lib/client/fetch-json";
import type { ContentKind, LifecycleAction } from "@/lib/cms/lifecycle";
import { forgetCopy, useLocalCopies } from "@/lib/hooks/use-local-copies";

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

const OVERTAKEN = "Somebody saved after you wrote this";

const storagePrefix = (kind: ContentKind, id: string | null) =>
  kind === "post" ? `devlogia-editor-${id ?? "new"}` : `devlogia-editor-page-${id ?? "new"}`;

const describeKept = (isKept: boolean) =>
  isKept ? "Your changes are kept in this browser." : "This browser cannot keep your changes, so do not close this page.";

function describeFailure(error: unknown, isKept: boolean): SaveState {
  if (error instanceof ApiError && error.status === 401) {
    return { status: "error", message: `You were signed out. ${describeKept(isKept)}`, canRetry: true, isSignedOut: true };
  }
  if (error instanceof ApiError && error.status < 500) {
    return { status: "error", message: error.message, canRetry: false };
  }
  return { status: "error", message: `Could not reach the server. ${describeKept(isKept)}`, canRetry: true };
}

type UseEditorDraftOptions = {
  readonly kind: ContentKind;
  readonly initialPost?: EditorPost;
  readonly userId: string;
  readonly isReadOnly: boolean;
  /** Called once a new post or page has an address of its own. */
  readonly onCreated: (post: EditorPost) => void;
  /** Called when a save shows that somebody else decided about it, for example in a review. */
  readonly onStatusChanged: () => void;
};

/**
 * Unsaved work together with what the changed fields said before. Without that nobody could tell
 * later which of two differences is the change of the author, and which was made by somebody else.
 */
type Copy = EditorPost & { readonly before?: Partial<EditorPost> };

const toCopy = (kind: ContentKind, post: EditorPost, saved: EditorPost): Copy => ({
  ...post,
  // Not when `saved` is the version of somebody else that still has to be compared.
  ...(post.updatedAt === saved.updatedAt
    ? {
        before: {
          ...Object.fromEntries(changedFields(kind, post, saved).map((field) => [field, saved[field]])),
          ...(post.publishedAt === saved.publishedAt ? {} : { publishedAt: saved.publishedAt }),
        },
      }
    : {}),
});

/** Whether a copy from an earlier visit has something that the server does not. */
const isNews = (kind: ContentKind, snapshot: Copy, stored: EditorPost = EMPTY_POST) =>
  changedFields(kind, { ...EMPTY_POST, ...snapshot }, stored).length > 0 ||
  (snapshot.before !== undefined && "publishedAt" in snapshot.before && snapshot.publishedAt !== stored.publishedAt);

export function useEditorDraft({ kind, initialPost, userId, isReadOnly, onCreated, onStatusChanged }: UseEditorDraftOptions) {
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

  const isDirty = hasUnsavedChanges(kind, post, saved);
  const unsaved = useMemo(() => (isDirty && !isReadOnly ? toCopy(kind, post, saved) : null), [isDirty, isReadOnly, kind, post, saved]);
  const copies = useLocalCopies<Copy>(storagePrefix(kind, post.id), userId, unsaved);
  const { isKept, remove: removeCopy, setAside } = copies;

  // What was written for another new post does not belong into this one once it is stored.
  const canRestore = !isReadOnly && post.id === (initialPost?.id ?? null);
  const pendingRestore = useMemo(
    () => (canRestore ? copies.earlier.find(({ snapshot }) => isNews(kind, snapshot, initialPost)) : undefined),
    [canRestore, copies.earlier, initialPost, kind],
  );
  // The server has the others already, so nobody has to be asked about them.
  useEffect(() => {
    copies.earlier.filter(({ snapshot }) => !isNews(kind, snapshot, initialPost)).forEach(({ key }) => forgetCopy(key));
  }, [copies.earlier, initialPost, kind]);

  /** The server has another version than the one that was edited here. Nothing is overwritten without a question. */
  const meet = useCallback(
    (theirs: EditorPost, base: EditorPost, message: string) => {
      const isTextSafe = changedFields(kind, theirs, base).length === 0;
      if (isTextSafe) {
        // Only the status moved on, for example because a reviewer decided.
        commit({ post: rebase(kind, latest.current.post, base, theirs), saved: theirs });
        setSaveState({ status: "idle" });
      } else {
        setConflict({ message, serverPost: theirs });
        setSaveState({ status: "conflict" });
      }
      return isTextSafe;
    },
    [commit, kind],
  );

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
          setLastSavedAt(stored.updatedAt);
          setSaveState({ status: "saved" });
          if (!sent.id) {
            onCreated(stored);
          }
          return next;
        } catch (error) {
          const theirs = error instanceof ApiError && error.status === 409 ? readConflict(kind, error.body) : null;
          if (!theirs) {
            setSaveState(describeFailure(error, isKept()));
          } else if (meet(theirs, base, (error as ApiError).message)) {
            onStatusChanged();
          }
          throw error;
        }
      };

      const result = queue.current.then(save);
      queue.current = result.catch(() => {});
      return result;
    },
    [commit, isKept, kind, meet, onCreated, onStatusChanged],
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
      const { post: current, saved: stored } = latest.current;
      if (hasUnsavedChanges(kind, current, stored)) {
        setAside(toCopy(kind, current, stored));
      }
      const { before, ...snapshot } = { ...EMPTY_POST, ...pendingRestore.snapshot };
      const updatedAt = stored.id ? snapshot.updatedAt : null;
      const restored = { ...snapshot, id: stored.id, authorId: stored.authorId, status: stored.status, updatedAt };
      if (updatedAt === stored.updatedAt) {
        commit({ post: restored });
      } else if (before) {
        // Somebody saved since then. Both start from what this copy was based on.
        const base = { ...restored, ...before };
        commit({ post: restored, saved: base });
        meet(stored, base, OVERTAKEN);
      } else {
        // Written by an older version of the editor. Every difference is a question.
        commit({ post: restored });
        setConflict({ message: OVERTAKEN, serverPost: stored });
        setSaveState({ status: "conflict" });
      }
      removeCopy(pendingRestore.key);
    }
  }, [commit, kind, meet, pendingRestore, removeCopy, setAside]);

  const discardLocalDraft = useCallback(() => {
    if (pendingRestore) {
      removeCopy(pendingRestore.key);
    }
  }, [pendingRestore, removeCopy]);

  /** Goes on from the stored version with `fields` on top. Nothing is saved yet. */
  const resolveConflict = useCallback(
    (fields: Partial<EditorPost>) => {
      if (conflict) {
        const { post: mine, saved: base } = latest.current;
        const isMyDate = Object.keys(fields).length > 0 && mine.publishedAt !== base.publishedAt;
        commit({ post: { ...conflict.serverPost, ...fields, ...(isMyDate ? { publishedAt: mine.publishedAt } : {}) }, saved: conflict.serverPost });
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
    forgetLocalDrafts: copies.removeAll,
  };
}

function readConflict(kind: ContentKind, body: unknown): EditorPost | null {
  const record = (body as Partial<Record<ContentKind, Parameters<typeof toEditorPost>[0]>> | null)?.[kind];
  return record ? toEditorPost(record) : null;
}
