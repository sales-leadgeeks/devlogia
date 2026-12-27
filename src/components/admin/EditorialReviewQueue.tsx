"use client";

import type { PostStatus } from "@prisma/client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { LocalTime } from "@/components/ui/local-time";
import { FeedbackDialog } from "@/components/workflow/feedback-dialog";
import { ReleaseDialog } from "@/components/workflow/release-dialog";
import { actionLabel, STATUS_COPY, StatusBadge } from "@/components/workflow/status";
import { fetchJson } from "@/lib/client/fetch-json";
import { availableActions, type AvailableAction, type ContentKind, type LifecycleActor } from "@/lib/cms/lifecycle";
import { can } from "@/lib/rbac";

export type ReviewItem = {
  readonly kind: ContentKind;
  readonly id: string;
  readonly title: string;
  readonly summary: string | null;
  readonly status: PostStatus;
  readonly updatedAt: string;
  readonly publishedAt: string | null;
  readonly authorId: string | null;
  readonly author: string | null;
  readonly tags: readonly string[];
  /** The latest note of a reviewer, when changes were requested. */
  readonly feedback: string | null;
};

type EditorialReviewQueueProps = {
  readonly items: readonly ReviewItem[];
  readonly user: LifecycleActor;
  readonly aiEnabled: boolean;
};

type OpenDialog = { readonly item: ReviewItem; readonly action: AvailableAction };

const TABS: readonly PostStatus[] = ["IN_REVIEW", "CHANGES_REQUESTED", "APPROVED", "SCHEDULED"];
const keyOf = (item: ReviewItem) => `${item.kind}:${item.id}`;

export function EditorialReviewQueue({ items, user, aiEnabled }: EditorialReviewQueueProps) {
  const router = useRouter();
  const [tab, setTab] = useState<PostStatus | "ALL">("ALL");
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [aiNews, setAiNews] = useState("");
  const [aiReviews, setAiReviews] = useState<Readonly<Record<string, string>>>({});

  const shown = items.filter((item) => tab === "ALL" || item.status === tab);

  async function withBusy(item: ReviewItem, work: () => Promise<void>) {
    setBusyKey(keyOf(item));
    try {
      await work();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Something went wrong");
    } finally {
      setBusyKey(null);
    }
  }

  const act = (item: ReviewItem, body: { action: string; publishedAt?: string; override?: boolean; feedback?: string }) =>
    withBusy(item, async () => {
      const { message } = await fetchJson<{ message: string }>(`/api/admin/${item.kind}s/${item.id}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // A decision counts for the version on screen. If it changed since, the server refuses.
        body: JSON.stringify({ ...body, expectedUpdatedAt: item.updatedAt }),
      });
      setDialog(null);
      toast.success(message);
      router.refresh();
    });

  const askAi = (item: ReviewItem) =>
    withBusy(item, async () => {
      setAiNews(`The AI is reading “${item.title}”.`);
      const { review } = await fetchJson<{ review: string }>(`/api/admin/posts/${item.id}/ai-review`, { method: "POST" });
      setAiReviews((current) => ({ ...current, [keyOf(item)]: review }));
      setAiNews(`The review of the AI is below “${item.title}”.`);
    });

  function start(item: ReviewItem, action: AvailableAction) {
    if (["publish", "schedule", "request_changes"].includes(action.action)) {
      setDialog({ item, action });
    } else {
      void act(item, { action: action.action });
    }
  }

  return (
    <div className="space-y-6">
      <p role="status" className="sr-only">
        {aiNews}
      </p>
      <div role="group" aria-label="Filter by status" className="flex flex-wrap gap-2">
        {(["ALL", ...TABS] as const).map((status) => (
          <button
            key={status}
            type="button"
            aria-pressed={tab === status}
            onClick={() => setTab(status)}
            className="rounded-full border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground transition hover:text-foreground aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background"
          >
            {status === "ALL" ? "Everything" : STATUS_COPY[status].label} (
            {status === "ALL" ? items.length : items.filter((item) => item.status === status).length})
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-10 text-center text-muted-foreground">
          {tab === "ALL" ? "Nothing is waiting. New submissions appear here." : `Nothing is ${STATUS_COPY[tab].label.toLowerCase()}.`}
        </p>
      ) : (
        <ul className="space-y-4">
          {shown.map((item) => {
            const isBusy = busyKey === keyOf(item);
            const actions = availableActions({ kind: item.kind, status: item.status, authorId: item.authorId, actor: user });
            const aiReview = aiReviews[keyOf(item)];
            return (
              <li key={keyOf(item)} className="space-y-4 rounded-xl border border-border bg-card p-5">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <StatusBadge status={item.status} />
                    {item.kind === "page" ? <Badge>Page</Badge> : null}
                    <span>
                      {item.author ?? "Unknown author"}, <LocalTime value={item.updatedAt} />
                    </span>
                    {item.status === "SCHEDULED" && item.publishedAt ? (
                      <span>
                        Goes live <LocalTime value={item.publishedAt} />
                      </span>
                    ) : null}
                  </div>
                  <h2 className="break-words text-base font-semibold">
                    <Link href={`/admin/${item.kind}s/${item.id}`} className="hover:underline">
                      {item.title}
                    </Link>
                  </h2>
                  {item.summary ? <p className="line-clamp-2 text-sm text-muted-foreground">{item.summary}</p> : null}
                  {item.tags.length > 0 ? <p className="text-xs text-muted-foreground">{item.tags.map((tag) => `#${tag}`).join(" ")}</p> : null}
                </div>

                {item.feedback ? (
                  <blockquote className="whitespace-pre-wrap border-l-2 border-amber-500 pl-3 text-sm">{item.feedback}</blockquote>
                ) : null}

                <div className="flex flex-wrap gap-2">
                  <Link href={`/admin/${item.kind}s/${item.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                    Open editor
                  </Link>
                  {aiEnabled && item.kind === "post" && can(user, "ai:review_post") ? (
                    <Button type="button" size="sm" variant="outline" isBusy={isBusy} onClick={() => void askAi(item)}>
                      {aiReview ? "Refresh AI review" : "AI review"}
                    </Button>
                  ) : null}
                  {actions.map((action) => (
                    <Button
                      key={action.action}
                      type="button"
                      size="sm"
                      variant={action.action === "approve" || (action.action === "publish" && !action.needsOverride) ? "default" : "outline"}
                      isBusy={isBusy}
                      onClick={() => start(item, action)}
                    >
                      {actionLabel(action.action, item.status)}
                    </Button>
                  ))}
                </div>

                {item.status === "IN_REVIEW" && item.authorId === user.id ? (
                  <p className="text-xs text-muted-foreground">You wrote this, so somebody else has to approve it.</p>
                ) : null}

                {aiReview ? (
                  <section aria-label="AI review" className="rounded-lg border border-border bg-muted/40 p-4">
                    <p className="text-xs font-medium text-muted-foreground">
                      Written by AI. It can be wrong, and the decision stays with you.
                    </p>
                    <p className="mt-2 whitespace-pre-wrap break-words text-sm">{aiReview}</p>
                  </section>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {dialog?.action.action === "request_changes" ? (
        <FeedbackDialog
          isBusy={busyKey !== null}
          onClose={() => setDialog(null)}
          onSend={(feedback) => void act(dialog.item, { action: "request_changes", feedback })}
        />
      ) : null}
      {dialog?.action.action === "publish" || dialog?.action.action === "schedule" ? (
        <ReleaseDialog
          kind={dialog.item.kind}
          action={dialog.action.action}
          needsOverride={dialog.action.needsOverride}
          scheduledFor={dialog.item.publishedAt}
          isBusy={busyKey !== null}
          onClose={() => setDialog(null)}
          onConfirm={(release) => void act(dialog.item, { action: dialog.action.action, ...release })}
        />
      ) : null}
    </div>
  );
}
