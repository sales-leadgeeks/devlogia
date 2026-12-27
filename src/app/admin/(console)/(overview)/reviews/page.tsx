import type { PostStatus } from "@prisma/client";
import Link from "next/link";

import { PageHeader } from "@/components/admin/PageHeader";
import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { EditorialReviewQueue, type ReviewItem } from "@/components/admin/EditorialReviewQueue";
import { LocalTime } from "@/components/ui/local-time";
import { LOCALE_NAMES, toLocale } from "@/i18n/config";
import { accountLabel, accountLabelSelect } from "@/lib/account/personal-data";
import { isAIEnabled } from "@/lib/ai/task";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { latestFeedbackFor } from "@/lib/cms/feedback";
import { listTranslationsInReview } from "@/lib/cms/translations";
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

  const author = { select: accountLabelSelect } as const;
  const queue = {
    where: { status: { in: QUEUE_STATUSES } },
    orderBy: { updatedAt: "asc" },
    take: QUEUE_LIMIT,
  } as const;
  const [posts, pages, translations] = await Promise.all([
    prisma.post.findMany({
      ...queue,
      where: { ...queue.where, ...(scope === "own" ? { authorId: user.id } : {}) },
      include: { author, tags: { include: { tag: true } } },
    }),
    can(user, "page:view") ? prisma.page.findMany({ ...queue, include: { author } }) : [],
    listTranslationsInReview(user, scope === "own"),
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
    author: accountLabel(row.author),
    tags: "tags" in row ? row.tags.map(({ tag }) => tag.name) : [],
    feedback: feedback.get(row.id) ?? null,
  });
  const items = [...posts.map((post) => toItem("post", post)), ...pages.map((page) => toItem("page", page))].sort(
    (a, b) => a.updatedAt.localeCompare(b.updatedAt),
  );

  return (
    <div className="space-y-6">
      <PageHeader title="Editorial Review Queue">
        Work that was submitted waits here until somebody other than its author approves it.
      </PageHeader>
      <EditorialReviewQueue items={items} user={{ id: user.id, role: user.role }} aiEnabled={await isAIEnabled()} />
      {translations.length > 0 ? (
        <section aria-labelledby="translations" className="space-y-3">
          <h2 id="translations" className="text-lg font-semibold">
            Translations
          </h2>
          <ul className="divide-y divide-border rounded-xl border border-border">
            {translations.map(({ postId, locale, title, updatedAt, post }) => (
              <li key={`${postId}-${locale}`} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3 text-sm">
                <div className="min-w-0">
                  <Link href={`/admin/posts/${postId}/translations/${locale}`} className="font-medium underline underline-offset-4">
                    {title}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {LOCALE_NAMES[toLocale(locale)]}, of “{post.title}”
                  </p>
                </div>
                <LocalTime value={updatedAt.toISOString()} className="text-xs text-muted-foreground" />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
