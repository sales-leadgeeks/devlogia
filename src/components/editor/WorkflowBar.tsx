"use client";

import { useState } from "react";
import { toast } from "sonner";

import type { EditorTransition, PersistOptions } from "@/components/editor/hooks/useEditorDraft";
import type { EditorPost, SaveState } from "@/components/editor/types";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { LocalTime } from "@/components/ui/local-time";
import { ReleaseDialog } from "@/components/workflow/release-dialog";
import { FeedbackDialog } from "@/components/workflow/feedback-dialog";
import { actionLabel, STATUS_COPY, StatusBadge } from "@/components/workflow/status";
import {
  availableActions,
  describeAction,
  planEdit,
  type AvailableAction,
  type ContentKind,
  type LifecycleAction,
  type LifecycleActor,
} from "@/lib/cms/lifecycle";

export type ReviewFeedback = { readonly text: string; readonly createdAt: string };

type WorkflowBarProps = {
  readonly kind: ContentKind;
  readonly post: EditorPost;
  readonly user: LifecycleActor;
  readonly feedback: ReviewFeedback | null;
  readonly isDirty: boolean;
  readonly isAutosaved: boolean;
  readonly saveState: SaveState;
  readonly lastSavedAt: string | null;
  readonly persist: (options: PersistOptions) => Promise<EditorPost>;
};

/** The step most people want next. It gets the prominent button. */
function primaryAction(actions: readonly AvailableAction[]): LifecycleAction | undefined {
  const order: readonly LifecycleAction[] = ["approve", "publish", "submit"];
  return order.find((name) => actions.some(({ action }) => action === name));
}

function SaveStatus({ saveState, lastSavedAt, isDirty, isAutosaved }: Pick<WorkflowBarProps, "saveState" | "lastSavedAt" | "isDirty" | "isAutosaved">) {
  if (saveState.status === "saving") {
    return <>Saving…</>;
  }
  if (saveState.status === "error") {
    return <span className="text-red-700 dark:text-red-300">Not saved. {saveState.message}</span>;
  }
  if (saveState.status === "conflict") {
    return <>Not saved. Somebody else changed it.</>;
  }
  if (isDirty) {
    return isAutosaved ? <>Unsaved changes</> : <>Unsaved changes. They stay in this browser until you save.</>;
  }
  return lastSavedAt ? (
    <>
      Saved <LocalTime value={lastSavedAt} />
    </>
  ) : (
    <>Changes are saved automatically</>
  );
}

/** Where the post is in the editorial process, whether it is saved, and what can happen next. */
export function WorkflowBar(props: WorkflowBarProps) {
  const { kind, post, user, feedback, isDirty, persist } = props;
  const [openAction, setOpenAction] = useState<AvailableAction | null>(null);
  const [sentFeedback, setSentFeedback] = useState<ReviewFeedback | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const subject = { kind, status: post.status, authorId: post.authorId, actor: user };
  const actions = availableActions(subject);
  const primary = primaryAction(actions);
  const reopensReview = isDirty && (post.status === "APPROVED" || post.status === "SCHEDULED") && planEdit(subject).reopensReview;
  const shownFeedback = post.status === "CHANGES_REQUESTED" ? (sentFeedback ?? feedback) : null;

  async function run(transition: EditorTransition) {
    setIsBusy(true);
    try {
      await persist({ reason: "manual", transition });
      setOpenAction(null);
      if (transition.action === "request_changes" && transition.feedback) {
        setSentFeedback({ text: transition.feedback, createdAt: new Date().toISOString() });
      }
      toast.success(describeAction(kind, transition.action));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Something went wrong");
    } finally {
      setIsBusy(false);
    }
  }

  function start(available: AvailableAction) {
    const needsDialog: readonly LifecycleAction[] = ["publish", "schedule", "request_changes", "unpublish"];
    if (needsDialog.includes(available.action)) {
      setOpenAction(available);
    } else {
      void run({ action: available.action });
    }
  }

  return (
    <section aria-label="Editorial status" className="rounded-xl border border-border bg-muted/40 px-4 py-3">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span data-testid="post-status">
              <StatusBadge status={post.status} />
            </span>
            <p role="status" className="text-xs text-muted-foreground">
              <SaveStatus {...props} />
            </p>
          </div>
          <p className="text-xs text-muted-foreground">
            {STATUS_COPY[post.status].describe(kind)}
            {post.status === "SCHEDULED" && post.publishedAt ? (
              <>
                {" "}
                Planned for <LocalTime value={post.publishedAt} className="font-medium text-foreground" />.
              </>
            ) : null}
          </p>
          {reopensReview ? (
            <p className="text-xs font-medium text-amber-800 dark:text-amber-200">
              Saving these changes sends the {kind} back to review.
            </p>
          ) : null}
        </div>
        {actions.length > 0 ? (
          <div className="flex flex-wrap gap-2 lg:justify-end">
            {actions.map((available) => (
              <Button
                key={available.action}
                type="button"
                size="sm"
                variant={available.action === primary ? "default" : "outline"}
                disabled={isBusy}
                onClick={() => start(available)}
              >
                {actionLabel(available.action, post.status)}
              </Button>
            ))}
          </div>
        ) : null}
      </div>

      {shownFeedback ? (
        <blockquote className="mt-3 border-l-2 border-amber-500 pl-3 text-sm">
          <p className="whitespace-pre-wrap">{shownFeedback.text}</p>
          <footer className="mt-1 text-xs text-muted-foreground">
            Reviewer, <LocalTime value={shownFeedback.createdAt} />
          </footer>
        </blockquote>
      ) : null}

      {openAction?.action === "publish" || openAction?.action === "schedule" ? (
        <ReleaseDialog
          kind={kind}
          content={post}
          action={openAction.action}
          needsOverride={openAction.needsOverride}
          scheduledFor={post.publishedAt}
          isBusy={isBusy}
          onClose={() => setOpenAction(null)}
          onConfirm={(release) => void run({ action: openAction.action, ...release })}
        />
      ) : null}
      {openAction?.action === "request_changes" ? (
        <FeedbackDialog
          isBusy={isBusy}
          onClose={() => setOpenAction(null)}
          onSend={(text) => void run({ action: "request_changes", feedback: text })}
        />
      ) : null}
      {openAction?.action === "unpublish" ? (
        <ConfirmDialog
          title={post.status === "SCHEDULED" ? `Cancel and move this ${kind} to drafts?` : `Take this ${kind} offline?`}
          description={
            post.status === "SCHEDULED"
              ? "It will not go live and has to be approved again."
              : "Its address stops working for readers, and it has to be approved again before it can return."
          }
          confirmLabel="Unpublish"
          isDestructive
          isBusy={isBusy}
          onClose={() => setOpenAction(null)}
          onConfirm={() => void run({ action: "unpublish" })}
        />
      ) : null}
    </section>
  );
}
