import type { Prisma } from "@prisma/client";
import type { Metadata } from "next";
import Link from "next/link";

import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { EmptyList } from "@/components/admin/list-controls";
import { Button } from "@/components/ui/button";
import { LocalTime } from "@/components/ui/local-time";
import { StatusBadge } from "@/components/workflow/status";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { commentFilter } from "@/lib/comments/service";
import { isDatabaseEnabled, prisma } from "@/lib/prisma";
import { can, grantScope } from "@/lib/rbac";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = buildMetadata({
  title: "Dashboard",
  description: "What needs attention, and what changed.",
});

export default async function DashboardPage() {
  const { user } = await requirePageAccess();
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="Dashboard unavailable" />;
  }

  // Writers see their own work here, like in the list of posts. Drafts of others are not their business.
  const mine: Prisma.PostWhereInput = grantScope(user, "post:view") === "own" ? { authorId: user.id } : {};
  const commentScope = grantScope(user, "comment:view");
  const [groups, pendingComments, recent, scheduled] = await Promise.all([
    prisma.post.groupBy({ by: ["status"], where: mine, _count: { _all: true } }),
    commentScope === "none"
      ? null
      : prisma.comment.count({
          where: commentFilter({ status: "PENDING", authorId: commentScope === "own" ? user.id : undefined }),
        }),
    prisma.post.findMany({
      where: mine,
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: 6,
      select: { id: true, title: true, status: true, updatedAt: true },
    }),
    prisma.post.findMany({
      where: { ...mine, status: "SCHEDULED" },
      orderBy: { publishedAt: "asc" },
      take: 4,
      select: { id: true, title: true, publishedAt: true },
    }),
  ]);
  const count = (status: (typeof groups)[number]["status"]) =>
    groups.find((group) => group.status === status)?._count._all ?? 0;

  const figures = [
    { label: "Drafts", value: count("DRAFT"), href: "/admin/posts?status=DRAFT" },
    {
      label: "In review",
      value: count("IN_REVIEW"),
      href: can(user, "post:review") ? "/admin/reviews" : "/admin/posts?status=IN_REVIEW",
    },
    { label: "Scheduled", value: count("SCHEDULED"), href: "/admin/posts?status=SCHEDULED" },
    { label: "Published", value: count("PUBLISHED"), href: "/admin/posts?status=PUBLISHED" },
    ...(pendingComments === null
      ? []
      : [{ label: "Comments to review", value: pendingComments, href: "/admin/comments" }]),
  ];

  return (
    <div className="space-y-10">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">
          {user.name && !user.name.includes("@") ? `Hello, ${user.name.split(" ")[0]}` : "Dashboard"}
        </h1>
        {can(user, "post:create") ? (
          <Button asChild>
            <Link href="/admin/posts/new">New post</Link>
          </Button>
        ) : null}
      </header>

      <section aria-label="Overview">
        <ul className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-border bg-border sm:grid-cols-3 xl:grid-cols-5">
          {figures.map(({ label, value, href }) => (
            <li key={label} className="bg-card last:max-sm:col-span-2 last:sm:max-xl:col-span-2">
              <Link href={href} className="block h-full p-5 transition hover:bg-muted hover:no-underline">
                <span className="block text-3xl font-semibold tabular-nums tracking-tight">{value}</span>
                <span className="mt-1 block text-muted-foreground">{label}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <div className="grid gap-10 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <section aria-labelledby="recent" className="space-y-4">
          <div className="flex items-baseline justify-between gap-4">
            <h2 id="recent" className="text-lg font-semibold">
              Recent updates
            </h2>
            <Link href="/admin/posts" className="text-primary underline-offset-4 hover:underline">
              All posts
            </Link>
          </div>
          {recent.length === 0 ? (
            <EmptyList>Nothing written yet.</EmptyList>
          ) : (
            <ul className="divide-y divide-border rounded-xl border border-border">
              {recent.map((post) => (
                <li key={post.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3">
                  <Link href={`/admin/posts/${post.id}`} className="min-w-0 break-words font-medium hover:underline">
                    {post.title}
                  </Link>
                  <span className="flex items-center gap-3 text-xs text-muted-foreground">
                    <LocalTime value={post.updatedAt} />
                    <StatusBadge status={post.status} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-labelledby="next" className="space-y-4">
          <h2 id="next" className="text-lg font-semibold">
            Coming up
          </h2>
          {scheduled.length === 0 ? (
            <EmptyList>Nothing is scheduled.</EmptyList>
          ) : (
            <ul className="space-y-3">
              {scheduled.map((post) => (
                <li key={post.id}>
                  <Link href={`/admin/posts/${post.id}`} className="font-medium hover:underline">
                    {post.title}
                  </Link>
                  {post.publishedAt ? (
                    <LocalTime value={post.publishedAt} className="block text-xs text-muted-foreground" />
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
