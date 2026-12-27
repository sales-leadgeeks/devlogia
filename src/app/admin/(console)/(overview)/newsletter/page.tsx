import { SubscriberStatus } from "@prisma/client";
import type { Metadata } from "next";

import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { CursorNav, EmptyList, FilterTabs, ListSearch } from "@/components/admin/list-controls";
import { AnnouncementList, SubscriberList } from "@/components/admin/NewsletterManager";
import { PageHeader } from "@/components/admin/PageHeader";
import { Button } from "@/components/ui/button";
import { readListParams, type ListSearchParams } from "@/lib/admin/list-params";
import { countSubscribers, listRecentAnnouncements, listSubscribers } from "@/lib/admin/newsletter";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { isEmailEnabled } from "@/lib/email/transport";
import { isDatabaseEnabled } from "@/lib/prisma";
import { can } from "@/lib/rbac";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = buildMetadata({ title: "Newsletter", description: "Subscribers, and what they got." });

const LABELS: Record<SubscriberStatus, string> = { ACTIVE: "Subscribed", PENDING: "Not confirmed", UNSUBSCRIBED: "Unsubscribed" };

export default async function NewsletterPage({ searchParams }: { readonly searchParams: ListSearchParams }) {
  const { user } = await requirePageAccess("newsletter:view");
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="Newsletter unavailable" />;
  }
  const { search, cursor, readChoice, href } = await readListParams(searchParams, "/admin/newsletter");
  const status = readChoice("status", Object.values(SubscriberStatus)) ?? "ACTIVE";
  const [{ subscribers, nextCursor }, counts, announcements] = await Promise.all([
    listSubscribers({ status, search, cursor, limit: 25 }),
    countSubscribers(),
    listRecentAnnouncements(),
  ]);
  const canManage = can(user, "newsletter:manage");

  return (
    <div className="space-y-10">
      <PageHeader
        title="Newsletter"
        actions={
          canManage ? (
            <Button asChild variant="outline">
              <a href="/api/admin/newsletter/export" download>
                Export subscribers
              </a>
            </Button>
          ) : null
        }
      >
        Everybody here confirmed their address. Each of them gets every post once.
      </PageHeader>
      {isEmailEnabled() ? null : (
        <p role="status" className="rounded-xl border border-amber-500/50 bg-amber-500/10 p-4 text-sm">
          This site cannot send email, so nobody can subscribe. Set <code>EMAIL_PROVIDER</code> to change that.
        </p>
      )}

      <section aria-labelledby="announcements" className="space-y-3">
        <h2 id="announcements" className="text-base font-semibold">
          Recent posts
        </h2>
        {announcements.length > 0 ? (
          <AnnouncementList
            canManage={canManage && isEmailEnabled()}
            posts={announcements.map((post) => ({
              ...post,
              publishedAt: post.publishedAt?.toISOString() ?? null,
              sentAt: post.sentAt?.toISOString() ?? null,
            }))}
          />
        ) : (
          <EmptyList>Nothing has been published yet.</EmptyList>
        )}
      </section>

      <section aria-labelledby="subscribers" className="space-y-4">
        <h2 id="subscribers" className="text-base font-semibold">
          People
        </h2>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <FilterTabs
            tabs={(["ACTIVE", "PENDING", "UNSUBSCRIBED"] as const).map((value) => ({
              href: href({ status: value }),
              label: LABELS[value],
              count: counts[value],
              isCurrent: status === value,
            }))}
          />
          <ListSearch label="Search subscribers" placeholder="Email address" query={search} keep={{ status }} />
        </div>
        {subscribers.length > 0 ? (
          <SubscriberList
            canManage={canManage}
            subscribers={subscribers.map(({ id, email, frequency, createdAt }) => ({ id, email, frequency, createdAt: createdAt.toISOString() }))}
          />
        ) : (
          <EmptyList>{search ? "Nobody matches your search." : "Nobody here yet."}</EmptyList>
        )}
        <CursorNav cursor={cursor} nextCursor={nextCursor} href={(page) => href({ status, ...page })} />
      </section>
    </div>
  );
}
