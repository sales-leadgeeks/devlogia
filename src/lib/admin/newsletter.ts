import type { Prisma, SubscriberStatus } from "@prisma/client";

import { publiclyVisible } from "@/lib/cms/visibility";
import { findPage } from "@/lib/pagination";
import { prisma } from "@/lib/prisma";

type ListOptions = {
  readonly status?: SubscriberStatus | null;
  readonly search?: string;
  readonly cursor?: string | null;
  readonly limit: number;
};

export async function listSubscribers({ status, search, cursor, limit }: ListOptions) {
  const filter: Prisma.SubscriberWhereInput = {
    ...(status ? { status } : {}),
    ...(search ? { email: { contains: search } } : {}),
  };
  const { items, nextCursor } = await findPage({
    cursor,
    limit,
    sortBy: "createdAt",
    find: ({ where, ...page }) =>
      prisma.subscriber.findMany({
        ...page,
        where: { AND: [where, filter] },
        select: { id: true, email: true, status: true, frequency: true, locale: true, createdAt: true, confirmedAt: true, unsubscribedAt: true },
      }),
  });
  return { subscribers: items, nextCursor };
}

export async function countSubscribers(): Promise<Record<SubscriberStatus, number>> {
  const groups = await prisma.subscriber.groupBy({ by: ["status"], _count: { _all: true } });
  const count = (status: SubscriberStatus) => groups.find((group) => group.status === status)?._count._all ?? 0;
  return { PENDING: count("PENDING"), ACTIVE: count("ACTIVE"), UNSUBSCRIBED: count("UNSUBSCRIBED") };
}

export type AnnouncementState = "none" | "waiting" | "sent" | "canceled";

/** Everything that waits, so that it can be stopped, then the newest posts and whether subscribers got them. */
export async function listRecentAnnouncements(limit = 8) {
  const query = { orderBy: { publishedAt: "desc" }, select: { id: true, title: true, publishedAt: true, announcement: true } } as const;
  const isWaiting = { announcement: { sentAt: null, canceledAt: null } } as const;
  const [waiting, others] = await Promise.all([
    prisma.post.findMany({ ...query, where: { AND: [publiclyVisible(), isWaiting] }, take: 500 }),
    prisma.post.findMany({ ...query, where: { AND: [publiclyVisible(), { NOT: isWaiting }] }, take: limit }),
  ]);
  return [...waiting, ...others].map(({ announcement, ...post }) => ({
    ...post,
    recipients: announcement?.recipients ?? 0,
    sentAt: announcement?.sentAt ?? null,
    state: (!announcement ? "none" : announcement.canceledAt ? "canceled" : announcement.sentAt ? "sent" : "waiting") as AnnouncementState,
  }));
}
