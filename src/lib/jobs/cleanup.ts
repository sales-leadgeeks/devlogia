import { newsletterProvider } from "@/lib/newsletter/providers";
import { prisma } from "@/lib/prisma";
import { readSettings } from "@/lib/settings";
import { addDays, startOfDay, updateStatistics } from "@/lib/statistics/rollup";

const BATCH = 1_000;
/** Leaves time for other jobs in the same request. What is left over is removed the next day. */
const TIME_BUDGET_MS = 20_000;

type Table = {
  readonly find: (take: number) => Promise<ReadonlyArray<{ readonly id: string }>>;
  readonly remove: (ids: string[]) => Promise<{ count: number }>;
};

/** In small steps, so that no other request waits for a lock on a large table. */
async function empty({ find, remove }: Table, deadline: number) {
  let removed = 0;
  while (Date.now() < deadline) {
    const ids = (await find(BATCH)).map(({ id }) => id);
    if (ids.length > 0) {
      removed += (await remove(ids)).count;
    }
    if (ids.length < BATCH) {
      break;
    }
  }
  return removed;
}

const select = { id: true } as const;
const among = (ids: string[]) => ({ where: { id: { in: ids } } });

/**
 * Removes what is no longer needed. How long things are kept is in the settings. Content, comments
 * and the statistics per day are never touched.
 */
export async function cleanUp(now = new Date()) {
  const { visitDays, messageDays, aiDays, auditDays } = await readSettings("retention");
  const before = (days: number) => addDays(startOfDay(now), -days);
  const old = { createdAt: { lt: before(messageDays) } };
  // Visits must be in the numbers per day before they go.
  await updateStatistics();

  const tables: Record<string, Table> = {
    visits: {
      find: (take) => prisma.pageView.findMany({ where: { createdAt: { lt: before(visitDays) } }, select, take }),
      remove: (ids) => prisma.pageView.deleteMany(among(ids)),
    },
    emails: {
      find: (take) => prisma.emailMessage.findMany({ where: { ...old, status: { not: "PENDING" } }, select, take }),
      remove: (ids) => prisma.emailMessage.deleteMany(among(ids)),
    },
    webhooks: {
      // Their deliveries go with them.
      find: (take) =>
        prisma.outboxEvent.findMany({ where: { ...old, status: { not: "PENDING" }, deliveries: { none: { status: "PENDING" } } }, select, take }),
      remove: (ids) => prisma.outboxEvent.deleteMany(among(ids)),
    },
    stripeEvents: {
      // Stripe repeats an event for three days at most.
      find: (take) => prisma.stripeEvent.findMany({ where: { receivedAt: { lt: before(messageDays) } }, select, take }),
      remove: (ids) => prisma.stripeEvent.deleteMany(among(ids)),
    },
    sessions: {
      find: (take) => prisma.userSession.findMany({ where: { expiresAt: { lt: now } }, select, take }),
      remove: (ids) => prisma.userSession.deleteMany(among(ids)),
    },
    links: {
      find: (take) => prisma.accountToken.findMany({ where: { expiresAt: { lt: before(messageDays) } }, select, take }),
      remove: (ids) => prisma.accountToken.deleteMany(among(ids)),
    },
    subscribers: {
      // Never confirmed, or ended. An external service has to know about the end first.
      find: (take) =>
        prisma.subscriber.findMany({
          where: {
            OR: [
              { status: "PENDING", ...old },
              { status: "UNSUBSCRIBED", unsubscribedAt: { lt: before(messageDays) }, ...(newsletterProvider() ? { syncedAt: { not: null } } : {}) },
            ],
          },
          select,
          take,
        }),
      remove: (ids) => prisma.subscriber.deleteMany(among(ids)),
    },
    aiRequests: {
      find: (take) => prisma.aIAuditLog.findMany({ where: { createdAt: { lt: before(aiDays) } }, select, take }),
      remove: (ids) => prisma.aIAuditLog.deleteMany(among(ids)),
    },
    audit: {
      // Earlier versions stored visits here. Nothing reads them.
      find: (take) =>
        prisma.auditLog.findMany({
          where: { OR: [{ action: { startsWith: "telemetry:" } }, ...(auditDays === null ? [] : [{ createdAt: { lt: before(auditDays) } }])] },
          select,
          take,
        }),
      remove: (ids) => prisma.auditLog.deleteMany(among(ids)),
    },
  };

  const deadline = Date.now() + TIME_BUDGET_MS;
  const removed: Record<string, number> = {};
  for (const [name, table] of Object.entries(tables)) {
    removed[name] = await empty(table, deadline);
  }
  return removed;
}
