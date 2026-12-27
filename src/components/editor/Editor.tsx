"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useEffectEvent, useState } from "react";
import { toast } from "sonner";

import { AiPanels } from "@/components/editor/AiPanels";
import { ConflictNotice } from "@/components/editor/ConflictNotice";
import { ContentField } from "@/components/editor/ContentField";
import { CoverField } from "@/components/editor/CoverField";
import { useEditorDraft } from "@/components/editor/hooks/useEditorDraft";
import { useMarkdownField } from "@/components/editor/hooks/useMarkdownField";
import { followTitle, toEditorPost } from "@/components/editor/lib/document";
import { LanguageFields } from "@/components/editor/LanguageFields";
import { PreviewLink } from "@/components/editor/PreviewLink";
import { SeoFields } from "@/components/editor/SeoFields";
import { SeriesField } from "@/components/editor/SeriesField";
import { TagsField } from "@/components/editor/TagsField";
import type { EditorPost } from "@/components/editor/types";
import { PresenceNotice } from "@/components/editor/PresenceNotice";
import { WorkflowBar, type ReviewFeedback } from "@/components/editor/WorkflowBar";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LocalTime } from "@/components/ui/local-time";
import { Textarea } from "@/components/ui/textarea";
import { RevisionHistory } from "@/components/workflow/revision-history";
import { ScheduleField } from "@/components/workflow/schedule-field";
import { fetchJson } from "@/lib/client/fetch-json";
import { planEdit, type ContentKind, type LifecycleActor } from "@/lib/cms/lifecycle";
import { can } from "@/lib/rbac";
import { slugInput } from "@/lib/utils";

type ContentEditorProps = {
  readonly kind?: ContentKind;
  readonly initialPost?: EditorPost;
  readonly user: LifecycleActor;
  readonly aiEnabled: boolean;
  /** Whether a news service is configured. */
  readonly newsEnabled?: boolean;
  /** What the last reviewer asked for. */
  readonly feedback?: ReviewFeedback | null;
};

/** Why this person can only read, or null when they can edit. */
function readOnlyReason(kind: ContentKind, user: LifecycleActor, post?: EditorPost) {
  if (!post) {
    return null;
  }
  const isEditor = kind === "post" ? can(user, "post:update", post) : can(user, "page:update");
  if (!isEditor) {
    return `You can read this ${kind} but not change it.`;
  }
  try {
    planEdit({ kind, status: post.status, authorId: post.authorId, actor: user });
    return null;
  } catch (error) {
    return (error as Error).message;
  }
}

/** The editor for posts and pages. Pages are posts without a summary, cover, tags and AI help. */
export function PostEditor({ kind = "post", initialPost, user, aiEnabled, newsEnabled = false, feedback = null }: ContentEditorProps) {
  const router = useRouter();
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [isBusy, setIsBusy] = useState(false);

  // The new address makes a reload open the saved draft. The router keeps this component mounted.
  const openSaved = useCallback(
    (post: EditorPost) => window.history.replaceState(null, "", `/admin/${kind}s/${post.id}`),
    [kind],
  );
  const [initialReason] = useState(() => readOnlyReason(kind, user, initialPost));
  const draft = useEditorDraft({ kind, initialPost, isReadOnly: initialReason !== null, onCreated: openSaved });
  const { post, saved, updateFields, persist } = draft;
  const author = { ...post, authorId: post.id ? post.authorId : user.id };
  const reason = post.id ? readOnlyReason(kind, user, { ...author, status: saved.status }) : null;

  const setContent = useCallback((contentMdx: string) => updateFields({ contentMdx }), [updateFields]);
  const field = useMarkdownField(post.contentMdx, setContent);

  const isLive = post.status === "PUBLISHED";
  const saveLabel = isLive ? `Update ${kind}` : post.status === "DRAFT" ? "Save draft" : "Save changes";
  const canDelete = Boolean(post.id) && (kind === "post" ? can(user, "post:delete", author) : can(user, "page:delete"));

  async function save() {
    try {
      await persist({ reason: "manual" });
      if (isLive) {
        toast.success(`The live ${kind} is up to date`);
      }
    } catch {
      // The status line and the conflict notice say what happened.
    }
  }

  const handleShortcut = useEffectEvent((event: KeyboardEvent) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      if (!reason) {
        void save();
      }
    }
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => handleShortcut(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  async function remove() {
    setIsBusy(true);
    try {
      await fetchJson(`/api/admin/${kind}s/${post.id}`, { method: "DELETE", credentials: "include" });
      draft.forgetLocalDraft();
      toast.success(kind === "post" ? "Post deleted" : "Page deleted");
      router.push(`/admin/${kind}s`);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : `The ${kind} could not be deleted`);
      setIsBusy(false);
      setIsDeleteOpen(false);
    }
  }

  async function restoreRevision(revisionId: string) {
    // Unsaved work becomes a revision of its own first, so restoring never loses anything.
    const current = draft.isDirty ? await persist({ reason: "manual" }) : post;
    const result = await fetchJson<Record<ContentKind, Parameters<typeof toEditorPost>[0]>>(
      `/api/admin/${kind}s/${current.id}/revisions/${revisionId}/restore`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ expectedUpdatedAt: current.updatedAt }),
      },
    );
    draft.replaceWith({ ...toEditorPost(result[kind]), ...(kind === "post" && !result.post.tags ? { tags: post.tags } : {}) });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{post.id ? `Edit ${kind}` : `Create a new ${kind}`}</h1>
        <div className="flex flex-wrap items-center gap-2">
          {post.id && !isLive ? <PreviewLink kind={kind} id={post.id} /> : null}
          {canDelete ? (
            <Button type="button" variant="outline" onClick={() => setIsDeleteOpen(true)}>
              Delete
            </Button>
          ) : null}
          {reason ? null : (
            <Button
              type="button"
              disabled={draft.saveState.status === "saving" || draft.conflict !== null || (!draft.isDirty && post.id !== null)}
              onClick={() => void save()}
            >
              {saveLabel}
            </Button>
          )}
        </div>
      </div>

      <WorkflowBar
        kind={kind}
        post={author}
        user={user}
        feedback={feedback}
        isDirty={draft.isDirty}
        isAutosaved={draft.isAutosaved}
        saveState={draft.saveState}
        lastSavedAt={draft.lastSavedAt}
        persist={persist}
      />
      {post.id ? <PresenceNotice kind={kind} id={post.id} isEditing={draft.isDirty} /> : null}

      {reason ? <p className="rounded-xl border border-border bg-muted/40 p-4 text-sm">{reason}</p> : null}

      {draft.pendingRestore ? (
        <div className="rounded-xl border border-amber-500/50 bg-amber-500/10 p-4 text-sm">
          <p className="font-medium">Unsaved changes from an earlier visit</p>
          <p className="mt-1 text-xs text-muted-foreground">
            This browser kept them <LocalTime value={draft.pendingRestore.autosavedAt} />. They were never saved.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" size="sm" onClick={draft.restoreLocalDraft}>
              Restore changes
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={draft.discardLocalDraft}>
              Discard
            </Button>
          </div>
        </div>
      ) : null}

      {draft.conflict ? (
        <ConflictNotice kind={kind} conflict={draft.conflict} base={saved} mine={post} onResolve={draft.resolveConflict} />
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <fieldset disabled={reason !== null} className="min-w-0 space-y-6">
          <legend className="sr-only">Content</legend>
          <div className="space-y-2">
            <Label htmlFor="title">Title</Label>
            <Input
              id="title"
              name="title"
              maxLength={180}
              placeholder="A compelling headline"
              value={post.title}
              onChange={(event) => updateFields(followTitle(post, event.target.value))}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="slug">Slug</Label>
            <Input
              id="slug"
              name="slug"
              placeholder="follows the title"
              aria-describedby="slug-hint"
              value={post.slug}
              onChange={(event) => updateFields({ slug: slugInput(event.target.value) })}
            />
            <p id="slug-hint" className="text-xs text-muted-foreground">
              The address: {kind === "post" ? "/blog/" : "/"}
              {post.slug || "…"}
              {isLive ? ". Links to the old address stop working when you change it." : ""}
            </p>
          </div>
          {kind === "post" ? (
            <div className="space-y-2">
              <Label htmlFor="summary">Summary</Label>
              <Textarea
                id="summary"
                name="summary"
                maxLength={320}
                className="min-h-20"
                placeholder="One or two sentences for lists, search results and social media."
                value={post.summary}
                onChange={(event) => updateFields({ summary: event.target.value })}
              />
            </div>
          ) : null}
          <ContentField value={post.contentMdx} onChange={setContent} field={field} />
        </fieldset>

        <aside className="min-w-0 space-y-6">
          <fieldset disabled={reason !== null} className="min-w-0 space-y-6">
            <legend className="sr-only">Settings</legend>
            {isLive ? (
              <ScheduleField
                label="Published at"
                hint="The date readers see. It cannot be in the future."
                value={post.publishedAt}
                onChange={(publishedAt) => updateFields({ publishedAt })}
              />
            ) : null}
            {kind === "post" ? (
              <>
                <CoverField value={post.coverUrl} onChange={(coverUrl) => updateFields({ coverUrl })} />
                <TagsField value={post.tags} onChange={(tags) => updateFields({ tags })} />
                <SeriesField title={post.series} position={post.seriesPosition} onChange={updateFields} />
                <SeoFields post={post} onChange={updateFields} />
                <AiPanels
                  isEnabled={aiEnabled}
                  hasNews={newsEnabled}
                  user={user}
                  post={post}
                  field={field}
                  onChange={updateFields}
                />
              </>
            ) : null}
          </fieldset>
          {kind === "post" ? <LanguageFields post={post} isDisabled={reason !== null} onChange={updateFields} /> : null}
          {post.id ? (
            <RevisionHistory
              kind={kind}
              id={post.id}
              version={saved.updatedAt}
              currentContent={post.contentMdx}
              canRestore={reason === null}
              onRestore={restoreRevision}
            />
          ) : null}
        </aside>
      </div>

      {isDeleteOpen ? (
        <ConfirmDialog
          title={`Delete “${post.title || "Untitled"}”?`}
          description={`This removes the ${kind} and its history for good.${isLive ? " Its address stops working." : ""}`}
          confirmLabel={`Delete ${kind}`}
          isDestructive
          isBusy={isBusy}
          onClose={() => setIsDeleteOpen(false)}
          onConfirm={() => void remove()}
        />
      ) : null}
    </div>
  );
}
