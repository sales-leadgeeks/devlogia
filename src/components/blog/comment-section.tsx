"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LocalTime } from "@/components/ui/local-time";
import { Textarea } from "@/components/ui/textarea";
import { fetchJson, sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";
import { useAsyncData } from "@/lib/hooks/use-async-data";

export type CommentItem = {
  readonly id: string;
  readonly postId: string;
  readonly parentId: string | null;
  readonly authorName: string;
  readonly content: string;
  readonly createdAt: string;
};

type CommentList = { readonly comments: readonly CommentItem[]; readonly isOpen: boolean };
type CommentSectionProps = { readonly postId: string; readonly canNotify?: boolean };

const MAX_LENGTH = 5000;

export function CommentSection({ postId, canNotify = false }: CommentSectionProps) {
  const url = `/api/posts/${postId}/comments`;
  const load = useCallback((signal: AbortSignal) => fetchJson<CommentList>(url, { signal }), [url]);
  const { data, error, isLoading, reload } = useAsyncData(load);
  const [replyTo, setReplyTo] = useState<CommentItem | null>(null);
  const formRef = useRef<HTMLHeadingElement>(null);

  const comments = data?.comments ?? [];
  const threads = comments.filter((comment) => !comment.parentId);
  const repliesTo = (id: string) => comments.filter((comment) => comment.parentId === id);
  const isOpen = data?.isOpen ?? false;

  function reply(comment: CommentItem) {
    setReplyTo(comment);
    formRef.current?.focus();
  }

  return (
    <section aria-labelledby="comments-title" className="my-12 space-y-8 rounded-xl border border-border bg-card p-5 sm:p-6">
      <h2 id="comments-title" className="text-xl font-bold tracking-tight">
        Discussion{comments.length > 0 ? ` (${comments.length})` : ""}
      </h2>

      {isLoading ? <p className="text-sm text-muted-foreground">Loading comments…</p> : null}
      {error ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-4 text-sm">
          <p>The comments could not be loaded.</p>
          <Button type="button" size="sm" variant="outline" onClick={reload}>
            Try again
          </Button>
        </div>
      ) : null}

      {threads.length > 0 ? (
        <ol className="space-y-6">
          {threads.map((comment) => (
            <li key={comment.id} className="space-y-4">
              <Comment comment={comment} onReply={isOpen ? reply : undefined} />
              {repliesTo(comment.id).length > 0 ? (
                <ol className="ml-4 space-y-4 border-l-2 border-border pl-4">
                  {repliesTo(comment.id).map((answer) => (
                    <li key={answer.id}>
                      <Comment comment={answer} onReply={isOpen ? reply : undefined} />
                    </li>
                  ))}
                </ol>
              ) : null}
            </li>
          ))}
        </ol>
      ) : null}
      {data && threads.length === 0 ? (
        <p className="text-sm text-muted-foreground">{isOpen ? "No comments yet. Start the discussion." : "There are no comments."}</p>
      ) : null}

      {isOpen ? (
        <div className="space-y-4 border-t border-border pt-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 ref={formRef} tabIndex={-1} className="text-base font-semibold outline-none!">
              {replyTo ? `Reply to ${replyTo.authorName}` : "Leave a comment"}
            </h3>
            {replyTo ? (
              <Button type="button" variant="ghost" size="sm" onClick={() => setReplyTo(null)}>
                Cancel reply
              </Button>
            ) : null}
          </div>
          <CommentForm
            url={url}
            parentId={replyTo?.id ?? null}
            canNotify={canNotify}
            onSent={() => {
              setReplyTo(null);
              reload();
            }}
          />
        </div>
      ) : null}
      {data && !isOpen ? <p className="text-sm text-muted-foreground">New comments are closed.</p> : null}
    </section>
  );
}

function Comment({ comment, onReply }: { readonly comment: CommentItem; readonly onReply?: (comment: CommentItem) => void }) {
  return (
    <article id={`comment-${comment.id}`} className="scroll-mt-28 space-y-1.5 text-sm">
      <header className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-semibold">{comment.authorName}</span>
        <LocalTime value={comment.createdAt} format="date" className="text-xs text-muted-foreground" />
      </header>
      <p className="whitespace-pre-wrap break-words leading-6">{comment.content}</p>
      {onReply ? (
        <button
          type="button"
          onClick={() => onReply(comment)}
          aria-label={`Reply to ${comment.authorName}`}
          className="text-xs font-medium text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          Reply
        </button>
      ) : null}
    </article>
  );
}

type CommentFormProps = {
  readonly url: string;
  readonly parentId: string | null;
  readonly canNotify: boolean;
  readonly onSent: () => void;
};

function CommentForm({ url, parentId, canNotify, onSent }: CommentFormProps) {
  const [authorName, setAuthorName] = useState("");
  const [authorEmail, setAuthorEmail] = useState("");
  const [content, setContent] = useState("");
  const [notifyReplies, setNotifyReplies] = useState(false);
  const [website, setWebsite] = useState("");
  const [result, setResult] = useState<"approved" | "pending" | null>(null);
  const { isPending, error, run } = useAction();
  const shownAt = useRef(0);
  useEffect(() => {
    shownAt.current = Date.now();
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setResult(null);
    const elapsedMs = Date.now() - shownAt.current;
    const response = await run(() =>
      sendJson<{ status: "approved" | "pending" }>("POST", url, {
        authorName,
        authorEmail,
        content,
        parentId,
        notifyReplies,
        website,
        elapsedMs,
      }),
    );
    if (response) {
      setContent("");
      setResult(response.status);
      onSent();
    }
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="comment-author-name">Name</Label>
          <Input
            id="comment-author-name"
            required
            maxLength={80}
            autoComplete="name"
            value={authorName}
            onChange={(event) => setAuthorName(event.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="comment-author-email">Email</Label>
          <Input
            id="comment-author-email"
            type="email"
            required
            autoComplete="email"
            aria-describedby="comment-email-hint"
            value={authorEmail}
            onChange={(event) => setAuthorEmail(event.target.value)}
          />
          <p id="comment-email-hint" className="text-xs text-muted-foreground">
            Never shown to readers.
          </p>
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="comment-content">Comment</Label>
        <Textarea
          id="comment-content"
          required
          maxLength={MAX_LENGTH}
          className="min-h-28"
          value={content}
          onChange={(event) => setContent(event.target.value)}
        />
      </div>
      {/* Programs fill in every field they find. People do not see this one. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label htmlFor="comment-website">Website</label>
        <input
          id="comment-website"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          value={website}
          onChange={(event) => setWebsite(event.target.value)}
        />
      </div>
      {canNotify ? (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4"
            checked={notifyReplies}
            onChange={(event) => setNotifyReplies(event.target.checked)}
          />
          Send me an email when somebody replies
        </label>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-red-700 dark:text-red-300">
          {error}
        </p>
      ) : null}
      <p role="status" className="text-sm">
        {result === "pending" ? "Thank you. Your comment appears once it has been approved." : null}
        {result === "approved" ? "Thank you. Your comment is online." : null}
      </p>
      <Button type="submit" disabled={isPending}>
        {isPending ? "Sending…" : parentId ? "Send reply" : "Send comment"}
      </Button>
    </form>
  );
}
