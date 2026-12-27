"use client";

import type { CommentStatus } from "@prisma/client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { LocalTime } from "@/components/ui/local-time";
import type { AdminComment } from "@/lib/admin/comments";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";

type ModerationAction = "approve" | "pending" | "spam" | "delete";

const STATUS: Record<CommentStatus, { readonly label: string; readonly variant: "warning" | "success" | "danger" }> = {
  PENDING: { label: "Waiting", variant: "warning" },
  APPROVED: { label: "Approved", variant: "success" },
  SPAM: { label: "Spam", variant: "danger" },
};

const ACTIONS: ReadonlyArray<{ action: ModerationAction; label: string; done: string; hiddenFor: CommentStatus }> = [
  { action: "approve", label: "Approve", done: "approved", hiddenFor: "APPROVED" },
  { action: "spam", label: "Spam", done: "marked as spam", hiddenFor: "SPAM" },
];

const count = (amount: number) => `${amount} ${amount === 1 ? "comment" : "comments"}`;

type CommentsManagerProps = { readonly comments: readonly AdminComment[]; readonly canDelete: boolean };

/** The moderation queue. The page decides which comments are on it. */
export function CommentsManager({ comments, canDelete }: CommentsManagerProps) {
  const router = useRouter();
  const [selection, setSelection] = useState<readonly string[]>([]);
  const [idsToDelete, setIdsToDelete] = useState<readonly string[] | null>(null);
  const { isPending, run } = useAction();
  const selected = comments.filter(({ id }) => selection.includes(id)).map(({ id }) => id);

  async function moderate(ids: readonly string[], action: ModerationAction, done: string) {
    const result = await run(async () => {
      try {
        return await sendJson<{ count: number }>("POST", "/api/admin/comments/bulk", { ids, action });
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "That did not work");
        throw error;
      }
    });
    setIdsToDelete(null);
    if (result) {
      toast.success(`${count(result.count)} ${done}`);
      setSelection((current) => current.filter((id) => !ids.includes(id)));
      router.refresh();
    }
  }

  function toggle(id: string) {
    setSelection((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  return (
    <div className="space-y-4">
      <label className="flex w-fit cursor-pointer items-center gap-2 text-xs font-medium text-muted-foreground">
        <input
          type="checkbox"
          className="size-4"
          checked={selected.length === comments.length}
          onChange={() => setSelection(selected.length === comments.length ? [] : comments.map(({ id }) => id))}
        />
        Select all on this page
      </label>
      <ul className="space-y-3">
        {comments.map((comment) => (
          <li key={comment.id} className="flex items-start gap-3 rounded-xl border border-border bg-card p-4">
            <input
              type="checkbox"
              className="mt-1 size-4 shrink-0"
              aria-label={`Select the comment by ${comment.authorName || "a deleted account"}`}
              checked={selection.includes(comment.id)}
              onChange={() => toggle(comment.id)}
            />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                <Badge variant={STATUS[comment.status].variant}>{STATUS[comment.status].label}</Badge>
                <span className="font-semibold text-foreground">{comment.authorName || "Deleted account"}</span>
                <span className="break-all">{comment.authorEmail}</span>
                <LocalTime value={comment.createdAt} />
              </div>
              <p className="whitespace-pre-wrap break-words text-sm">{comment.content}</p>
              <p className="text-xs text-muted-foreground">
                {comment.parentId ? "Reply on" : "On"}{" "}
                <Link href={`/blog/${comment.post.slug}`} target="_blank" className="font-medium text-foreground hover:underline">
                  {comment.post.title}
                </Link>
              </p>
              {comment.flags ? <p className="text-xs text-amber-900 dark:text-amber-200">Noticed: {comment.flags}</p> : null}
              <div className="flex flex-wrap gap-2 pt-1">
                {ACTIONS.filter(({ hiddenFor }) => hiddenFor !== comment.status).map(({ action, label, done }) => (
                  <Button
                    key={action}
                    type="button"
                    size="sm"
                    variant={action === "approve" ? "default" : "outline"}
                    isBusy={isPending}
                    onClick={() => void moderate([comment.id], action, done)}
                  >
                    {label}
                  </Button>
                ))}
                {canDelete ? (
                  <Button type="button" size="sm" variant="outline" isBusy={isPending} onClick={() => setIdsToDelete([comment.id])}>
                    Delete
                  </Button>
                ) : null}
              </div>
            </div>
          </li>
        ))}
      </ul>

      {selected.length > 0 ? (
        <div
          role="region"
          aria-label="Actions for selected comments"
          data-bottom-bar=""
          className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-3 shadow-xl"
        >
          <span className="text-xs font-semibold">{count(selected.length)} selected</span>
          <div className="flex flex-wrap gap-2">
            {ACTIONS.map(({ action, label, done }) => (
              <Button key={action} type="button" size="sm" variant="outline" isBusy={isPending} onClick={() => void moderate(selected, action, done)}>
                {label}
              </Button>
            ))}
            {canDelete ? (
              <Button type="button" size="sm" variant="outline" isBusy={isPending} onClick={() => setIdsToDelete(selected)}>
                Delete
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      {idsToDelete ? (
        <ConfirmDialog
          title={`Delete ${count(idsToDelete.length)}?`}
          description="Replies to them are deleted as well. This cannot be undone."
          confirmLabel="Delete"
          isDestructive
          isBusy={isPending}
          onConfirm={() => void moderate(idsToDelete, "delete", "deleted")}
          onClose={() => setIdsToDelete(null)}
        />
      ) : null}
    </div>
  );
}
