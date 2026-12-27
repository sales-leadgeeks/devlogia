import type { Metadata } from "next";
import Link from "next/link";

import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { DeleteFeedbackButton } from "@/components/admin/DeleteFeedbackButton";
import { CursorNav, EmptyList } from "@/components/admin/list-controls";
import { PageHeader } from "@/components/admin/PageHeader";
import { LocalTime } from "@/components/ui/local-time";
import { listFeedback } from "@/lib/admin/feedback";
import { readListParams, type ListSearchParams } from "@/lib/admin/list-params";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { isDatabaseEnabled } from "@/lib/prisma";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = buildMetadata({ title: "Notes from readers" });

export default async function FeedbackPage({ searchParams }: { readonly searchParams: ListSearchParams }) {
  const { user, scope } = await requirePageAccess("comment:view");
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="Notes unavailable" />;
  }
  const { cursor, href } = await readListParams(searchParams, "/admin/feedback");
  const { feedback, nextCursor } = await listFeedback({ authorId: scope === "own" ? user.id : undefined, cursor, limit: 30 });

  return (
    <div className="space-y-6">
      <PageHeader title="Notes from readers">Sent with “Was this useful?” below an article. They are private and have no name on them.</PageHeader>
      {feedback.length === 0 ? (
        <EmptyList>No notes yet.</EmptyList>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {feedback.map(({ id, message, createdAt, post }) => (
            <li key={id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 px-4 py-4">
              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="whitespace-pre-wrap break-words text-sm leading-6">{message}</p>
                <p className="text-xs text-muted-foreground">
                  <Link href={`/admin/posts/${post.id}`} className="underline underline-offset-4">
                    {post.title}
                  </Link>
                  , <LocalTime value={createdAt} />
                </p>
              </div>
              <DeleteFeedbackButton id={id} title={post.title} />
            </li>
          ))}
        </ul>
      )}
      <CursorNav cursor={cursor} nextCursor={nextCursor} href={href} />
    </div>
  );
}
