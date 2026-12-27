import type { ContentEffects } from "@/lib/cms/engine";
import { pages } from "@/lib/cms/pages";
import { posts } from "@/lib/cms/posts";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

const BATCH_SIZE = 50;

export type ScheduledPublishingResult = {
  readonly published: number;
  /** Rows that could not be published now. They stay scheduled, so the next run tries again. */
  readonly failed: number;
  readonly effects: readonly ContentEffects[];
};

/**
 * Publishes every post and page whose time has come. Safe to run from several workers at once: a
 * row is published by exactly one of them. A row that fails does not hold up the others.
 */
export async function publishDueContent(options: { readonly now?: Date } = {}): Promise<ScheduledPublishingResult> {
  const now = options.now ?? new Date();
  const due = {
    where: { status: "SCHEDULED", publishedAt: { lte: now } },
    orderBy: { publishedAt: "asc" },
    take: BATCH_SIZE,
    select: { id: true },
  } as const;
  const [duePosts, duePages] = await Promise.all([prisma.post.findMany(due), prisma.page.findMany(due)]);

  const effects: ContentEffects[] = [];
  let failed = 0;
  const jobs = [
    ...duePosts.map(({ id }) => ({ id, kind: "post", publish: () => posts.publishDue(id, now) })),
    ...duePages.map(({ id }) => ({ id, kind: "page", publish: () => pages.publishDue(id, now) })),
  ];
  for (const { id, kind, publish } of jobs) {
    try {
      const change = await publish();
      if (change) {
        effects.push(change.effects);
      }
    } catch (error) {
      failed += 1;
      logger.error({ err: error, id, kind }, "Could not publish scheduled content");
    }
  }

  return { published: effects.length, failed, effects };
}
