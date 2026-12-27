"use client";

import type { PostStatus } from "@prisma/client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { LocalTime } from "@/components/ui/local-time";
import { StatusBadge } from "@/components/workflow/status";
import { fetchJson } from "@/lib/client/fetch-json";
import { availableActions, type LifecycleActor } from "@/lib/cms/lifecycle";
import { can } from "@/lib/rbac";

export type AdminPostListItem = {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly summary: string | null;
  readonly status: PostStatus;
  readonly authorId: string | null;
  readonly updatedAt: string;
  readonly tags: ReadonlyArray<{ readonly tag: { readonly id: string; readonly name: string } }>;
};

type BulkPostManagerProps = {
  readonly posts: readonly AdminPostListItem[];
  readonly user: LifecycleActor;
  /** Whether subscribers get an email about every new post. */
  readonly announces: boolean;
};

type BulkAction = "submit" | "publish" | "draft" | "delete";
type BulkResult = {
  readonly count: number;
  readonly results: ReadonlyArray<{ readonly id: string; readonly ok: boolean; readonly error?: string }>;
};

const LABELS: Record<BulkAction, { readonly button: string; readonly done: string }> = {
  submit: { button: "Submit for review", done: "submitted for review" },
  publish: { button: "Publish", done: "published" },
  draft: { button: "Move to drafts", done: "moved to drafts" },
  delete: { button: "Delete", done: "deleted" },
};

const count = (amount: number) => `${amount} ${amount === 1 ? "post" : "posts"}`;

/** The selected posts an action can work on, by the same rules the server applies. */
function allows(action: BulkAction, post: AdminPostListItem, user: LifecycleActor) {
  if (action === "delete") {
    const isPublic = post.status === "PUBLISHED" || post.status === "SCHEDULED";
    return can(user, "post:delete", post) && (!isPublic || can(user, "post:publish"));
  }
  const wanted = { submit: ["submit"], publish: ["publish"], draft: ["withdraw", "unpublish"] }[action];
  return availableActions({ kind: "post", status: post.status, authorId: post.authorId, actor: user }).some((available) =>
    wanted.includes(available.action),
  );
}

export function BulkPostManager({ posts, user, announces }: BulkPostManagerProps) {
  const router = useRouter();
  const [selection, setSelection] = useState<readonly string[]>([]);
  const [pending, setPending] = useState<BulkAction | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [failures, setFailures] = useState<ReadonlyArray<{ readonly title: string; readonly error: string }>>([]);

  // Posts that left the page, by paging or deletion, are no longer selected.
  const selected = posts.filter((post) => selection.includes(post.id));
  const isAllSelected = posts.length > 0 && selected.length === posts.length;
  const actions = (["submit", "publish", "draft", "delete"] as const).filter((action) =>
    selected.some((post) => allows(action, post, user)),
  );
  const unreviewed = selected.filter(({ status }) => !["APPROVED", "SCHEDULED", "PUBLISHED"].includes(status)).length;

  function toggle(id: string) {
    setSelection((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  async function run(action: BulkAction) {
    setIsBusy(true);
    setFailures([]);
    try {
      const result = await fetchJson<BulkResult>("/api/admin/posts/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, postIds: selected.map(({ id }) => id), override: action === "publish" }),
      });
      showResult(action, result);
    } catch (error) {
      // When nothing could be done the API answers with an error that still lists the reasons.
      const body = (error as { body?: BulkResult | null }).body;
      if (body?.results) {
        showResult(action, body);
      } else {
        toast.error(error instanceof Error ? error.message : "The action failed");
      }
    } finally {
      setIsBusy(false);
      setPending(null);
    }
  }

  function showResult(action: BulkAction, { count: done, results }: BulkResult) {
    const titles = new Map(posts.map((post) => [post.id, post.title]));
    setFailures(
      results.flatMap((result) =>
        result.ok ? [] : [{ title: titles.get(result.id) ?? "Unknown post", error: result.error ?? "Failed" }],
      ),
    );
    setSelection(results.filter((result) => !result.ok).map(({ id }) => id));
    if (done > 0) {
      toast.success(`${count(done)} ${LABELS[action].done}`);
      router.refresh();
    }
  }

  if (posts.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-border p-8 text-center text-muted-foreground">
        No posts here. Create one, or choose another status.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <label className="flex w-fit cursor-pointer items-center gap-2 text-xs font-medium text-muted-foreground">
        <input
          type="checkbox"
          checked={isAllSelected}
          onChange={() => setSelection(isAllSelected ? [] : posts.map(({ id }) => id))}
          className="size-4 rounded border-border"
        />
        Select all on this page
      </label>

      {failures.length > 0 ? (
        <div role="alert" className="rounded-xl border border-amber-500/50 bg-amber-500/10 p-4 text-sm">
          <p className="font-medium">{count(failures.length)} stayed as {failures.length === 1 ? "it was" : "they were"}</p>
          <ul className="mt-2 space-y-1 text-xs">
            {failures.map((failure, index) => (
              <li key={index}>
                <span className="font-medium">{failure.title}:</span> {failure.error}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <ul className="space-y-3">
        {posts.map((post) => {
          const isSelected = selection.includes(post.id);
          return (
            <li
              key={post.id}
              className={`flex items-start gap-3 rounded-xl border p-4 transition ${
                isSelected ? "border-primary bg-primary/5" : "border-border bg-background"
              }`}
            >
              <input
                type="checkbox"
                aria-label={`Select ${post.title}`}
                checked={isSelected}
                onChange={() => toggle(post.id)}
                className="mt-1.5 size-4 shrink-0 rounded border-border"
              />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                  <Link href={`/admin/posts/${post.id}`} className="min-w-0 break-words text-base font-semibold hover:underline">
                    {post.title}
                  </Link>
                  <StatusBadge status={post.status} />
                </div>
                <p className="truncate text-xs text-muted-foreground">
                  /{post.slug} · Changed <LocalTime value={post.updatedAt} format="date" />
                </p>
                {post.summary ? <p className="line-clamp-2 text-sm text-muted-foreground">{post.summary}</p> : null}
                {post.tags.length > 0 ? (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {post.tags.map(({ tag }) => (
                      <Badge key={tag.id}>#{tag.name}</Badge>
                    ))}
                  </div>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>

      {selected.length > 0 ? (
        <div
          role="region"
          aria-label="Actions for selected posts"
          data-bottom-bar=""
          className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-3 shadow-xl"
        >
          <span className="text-xs font-semibold">{count(selected.length)} selected</span>
          <div className="flex flex-wrap gap-2">
            {actions.map((action) => (
              <Button
                key={action}
                type="button"
                size="sm"
                variant={action === "publish" ? "default" : "outline"}
                isBusy={isBusy}
                onClick={() => (action === "submit" ? void run(action) : setPending(action))}
              >
                {LABELS[action].button}
              </Button>
            ))}
            {actions.length === 0 ? <span className="text-xs text-muted-foreground">Nothing you can do with these</span> : null}
          </div>
        </div>
      ) : null}

      {pending === "publish" ? (
        <ConfirmDialog
          title={`Publish ${count(selected.length)}?`}
          description={
            announces
              ? "Readers can see them right away. Subscribers get an email about each new one a few minutes later. Until then you can stop that under Newsletter."
              : "Readers can see them right away."
          }
          confirmLabel={unreviewed > 0 && can(user, "post:publish_unreviewed") ? "Publish without review" : "Publish now"}
          isBusy={isBusy}
          onConfirm={() => void run("publish")}
          onClose={() => setPending(null)}
        >
          {unreviewed > 0 ? (
            <p>
              Nobody has approved {unreviewed === selected.length ? "them" : `${unreviewed} of them`}.{" "}
              {can(user, "post:publish_unreviewed")
                ? "The audit log records that you skipped the review."
                : "Those will be left out."}
            </p>
          ) : null}
        </ConfirmDialog>
      ) : null}
      {pending === "draft" || pending === "delete" ? (
        <ConfirmDialog
          title={pending === "delete" ? `Delete ${count(selected.length)}?` : `Move ${count(selected.length)} to drafts?`}
          description={
            pending === "delete"
              ? "This removes the posts and their history for good."
              : "Published posts go offline and have to be approved again."
          }
          confirmLabel={LABELS[pending].button}
          isDestructive={pending === "delete"}
          isBusy={isBusy}
          onConfirm={() => void run(pending)}
          onClose={() => setPending(null)}
        />
      ) : null}
    </div>
  );
}
