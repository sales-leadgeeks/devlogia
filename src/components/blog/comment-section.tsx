"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LocalTime } from "@/components/ui/local-time";
import { Textarea } from "@/components/ui/textarea";
import { useTranslator } from "@/i18n/client";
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
  const t = useTranslator();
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
        {t("comments.title")}
        {comments.length > 0 ? ` (${comments.length})` : ""}
      </h2>

      {isLoading ? <p className="text-sm text-muted-foreground">{t("comments.loading")}</p> : null}
      {error ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-4 text-sm">
          <p>{t("comments.failed")}</p>
          <Button type="button" size="sm" variant="outline" onClick={reload}>
            {t("tryAgain")}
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
        <p className="text-sm text-muted-foreground">{t(isOpen ? "comments.empty" : "comments.none")}</p>
      ) : null}

      {isOpen ? (
        <div className="space-y-4 border-t border-border pt-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 ref={formRef} tabIndex={-1} className="text-base font-semibold outline-none!">
              {replyTo ? t("comments.replyTo", { name: replyTo.authorName || t("comments.deleted") }) : t("comments.leave")}
            </h3>
            {replyTo ? (
              <Button type="button" variant="ghost" size="sm" onClick={() => {
                  setReplyTo(null);
                  formRef.current?.focus();
                }}
              >
                {t("comments.cancelReply")}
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
      {data && !isOpen ? <p className="text-sm text-muted-foreground">{t("comments.closed")}</p> : null}
    </section>
  );
}

function Comment({ comment, onReply }: { readonly comment: CommentItem; readonly onReply?: (comment: CommentItem) => void }) {
  const t = useTranslator();
  return (
    <article id={`comment-${comment.id}`} className="scroll-mt-28 space-y-1.5 text-sm">
      <header className="flex flex-wrap items-baseline gap-x-2">
        <span className={comment.authorName ? "font-semibold" : "text-muted-foreground"}>{comment.authorName || t("comments.deleted")}</span>
        <LocalTime value={comment.createdAt} format="date" locale={t.locale} className="text-xs text-muted-foreground" />
      </header>
      <p className="whitespace-pre-wrap break-words leading-6">{comment.content}</p>
      {onReply ? (
        <button
          type="button"
          onClick={() => onReply(comment)}
          aria-label={t("comments.replyTo", { name: comment.authorName || t("comments.deleted") })}
          className="text-xs font-medium text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          {t("comments.reply")}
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
  const t = useTranslator();
  const [authorName, setAuthorName] = useState("");
  const [authorEmail, setAuthorEmail] = useState("");
  const [content, setContent] = useState("");
  const [notifyReplies, setNotifyReplies] = useState(false);
  const [website, setWebsite] = useState("");
  const [result, setResult] = useState<"approved" | "pending" | null>(null);
  const { isPending, error, isEmailWrong, run } = useAction();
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
          <Label htmlFor="comment-author-name">{t("comments.name")}</Label>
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
          <Label htmlFor="comment-author-email">{t("comments.email")}</Label>
          <Input
            id="comment-author-email"
            type="email"
            required
            autoComplete="email"
            aria-invalid={isEmailWrong || undefined}
            aria-describedby="comment-email-hint"
            value={authorEmail}
            onChange={(event) => setAuthorEmail(event.target.value)}
          />
          <p id="comment-email-hint" className="text-xs text-muted-foreground">
            {t("comments.emailHint")}
          </p>
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="comment-content">{t("comments.comment")}</Label>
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
        <label htmlFor="comment-website">{t("trap.label")}</label>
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
          {t("comments.notify")}
        </label>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <p role="status" className="text-sm">
        {result === "pending" ? t("comments.pending") : null}
        {result === "approved" ? t("comments.approved") : null}
      </p>
      <Button type="submit" isBusy={isPending}>
        {t(isPending ? "sending" : parentId ? "comments.sendReply" : "comments.send")}
      </Button>
    </form>
  );
}
