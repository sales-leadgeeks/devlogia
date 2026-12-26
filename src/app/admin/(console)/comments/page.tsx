import type { CommentStatus } from "@prisma/client";
import type { Metadata } from "next";
import Link from "next/link";

import { CommentsManager } from "@/components/admin/CommentsManager";
import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { listComments } from "@/lib/admin/comments";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { isDatabaseEnabled } from "@/lib/prisma";
import { can } from "@/lib/rbac";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = buildMetadata({
  title: "Comments Moderation",
  description: "Review, approve, and moderate reader comments.",
});

type CommentsPageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const EMPTY: Record<CommentStatus | "ALL", string> = {
  PENDING: "Nothing is waiting. New comments appear here first.",
  APPROVED: "No approved comments yet.",
  SPAM: "No spam. Comments that look like it end up here instead of in the queue.",
  ALL: "No comments yet.",
};

export default async function CommentsPage({ searchParams }: CommentsPageProps) {
  const { user, scope } = await requirePageAccess("comment:view");
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="Comments unavailable" />;
  }

  const params = await searchParams;
  const read = (name: string) => (typeof params[name] === "string" ? params[name].trim() : "");
  const view = (["PENDING", "APPROVED", "SPAM", "ALL"] as const).find((value) => value === read("status")) ?? "PENDING";
  const search = read("q").slice(0, 200);
  const cursor = read("cursor") || null;
  const { comments, nextCursor, counts } = await listComments({
    status: view === "ALL" ? undefined : view,
    search: search || undefined,
    authorId: scope === "own" ? user.id : undefined,
    cursor,
    limit: 25,
  });
  const href = (changes: Record<string, string>) =>
    `/admin/comments?${new URLSearchParams({ status: view, ...(search ? { q: search } : {}), ...changes })}`;
  const tabs = [
    { view: "PENDING", label: "Pending", count: counts.PENDING },
    { view: "APPROVED", label: "Approved", count: counts.APPROVED },
    { view: "SPAM", label: "Spam", count: counts.SPAM },
    { view: "ALL", label: "All", count: counts.PENDING + counts.APPROVED + counts.SPAM },
  ] as const;

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Comments moderation</h1>
        <p className="text-sm text-muted-foreground">
          {scope === "own" ? "The discussion on your posts." : "What readers write, before others can see it."}
        </p>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Filter by status" className="flex flex-wrap gap-2">
          {tabs.map((tab) => (
            <Link
              key={tab.view}
              href={href({ status: tab.view })}
              aria-current={view === tab.view ? "page" : undefined}
              className="rounded-full border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground transition hover:text-foreground aria-[current=page]:border-foreground aria-[current=page]:bg-foreground aria-[current=page]:text-background"
            >
              {tab.label} ({tab.count})
            </Link>
          ))}
        </nav>
        <form role="search" className="flex w-full gap-2 sm:w-auto">
          <input type="hidden" name="status" value={view} />
          <Input name="q" type="search" defaultValue={search} aria-label="Search comments" placeholder="Name, email, text or post" className="sm:w-64" />
          <Button type="submit" variant="outline">
            Search
          </Button>
        </form>
      </div>

      {comments.length > 0 ? (
        <CommentsManager comments={comments} canDelete={can(user, "comment:delete")} />
      ) : (
        <p className="rounded-xl border border-dashed border-border p-10 text-center text-muted-foreground">
          {search ? "No comment matches your search." : EMPTY[view]}
        </p>
      )}

      {cursor || nextCursor ? (
        <div className="flex justify-between">
          {cursor ? (
            <Link href={href({})} className={buttonVariants({ variant: "outline", size: "sm" })}>
              Newest
            </Link>
          ) : (
            <span />
          )}
          {nextCursor ? (
            <Link href={href({ cursor: nextCursor })} className={buttonVariants({ variant: "outline", size: "sm" })}>
              Older
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
