import type { PostStatus } from "@prisma/client";

import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { EditorialReviewQueue, type ReviewItem } from "@/components/admin/EditorialReviewQueue";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { latestFeedbackFor } from "@/lib/cms/feedback";
import { isDatabaseEnabled, prisma } from "@/lib/prisma";
import { can } from "@/lib/rbac";
import { buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata({
  title: "Editorial Reviews",
  description: "Review queue pipeline for editorial approval.",
});

const QUEUE_STATUSES: PostStatus[] = ["IN_REVIEW", "CHANGES_REQUESTED", "APPROVED", "SCHEDULED"];
/** Oldest first and limited: a queue this long needs more reviewers, not a longer page. */
const QUEUE_LIMIT = 100;

export default async function EditorialReviewsPage() {
  const { user, scope } = await requirePageAccess("post:submit_review");
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="Editorial queue unavailable" />;
  }

  const author = { select: { email: true } } as const;
  const queue = { where: { status: { in: QUEUE_STATUSES } }, orderBy: { updatedAt: "asc" }, take: QUEUE_LIMIT } as const;
  const [posts, pages] = await Promise.all([
    prisma.post.findMany({
      ...queue,
      where: { ...queue.where, ...(scope === "own" ? { authorId: user.id } : {}) },
      include: { author, tags: { include: { tag: true } } },
    }),
    can(user, "page:view") ? prisma.page.findMany({ ...queue, include: { author } }) : [],
  ]);
  const feedback = await latestFeedbackFor(
    [...posts, ...pages].filter(({ status }) => status === "CHANGES_REQUESTED").map(({ id }) => id),
  );

  const toItem = (kind: ReviewItem["kind"], row: (typeof posts)[number] | (typeof pages)[number]): ReviewItem => ({
    kind,
    id: row.id,
    title: row.title,
    summary: "summary" in row ? row.summary : null,
    status: row.status,
    updatedAt: row.updatedAt.toISOString(),
    publishedAt: row.publishedAt?.toISOString() ?? null,
    authorId: row.authorId,
    author: row.author?.email ?? null,
    tags: "tags" in row ? row.tags.map(({ tag }) => tag.name) : [],
    feedback: feedback.get(row.id) ?? null,
  });
  const items = [...posts.map((post) => toItem("post", post)), ...pages.map((page) => toItem("page", page))].sort((a, b) =>
    a.updatedAt.localeCompare(b.updatedAt),
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Editorial Review Queue</h1>
        <p className="text-sm text-muted-foreground">
          Work that was submitted waits here until somebody other than its author approves it.
        </p>
      </div>
      <EditorialReviewQueue items={items} user={{ id: user.id, role: user.role }} />
    </div>
  );
}
