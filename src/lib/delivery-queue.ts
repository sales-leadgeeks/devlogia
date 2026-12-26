import { DeliveryStatus } from "@prisma/client";

/**
 * Reliable delivery on top of a database table, shared by webhooks and email.
 *
 * Due rows are claimed with a lease, sent, and then marked delivered, rescheduled with exponential
 * backoff, or, after the last attempt, dead. Any number of workers may run at the same time: every
 * step changes a row only if it still is in the state the worker saw. Delivery is "at least once":
 * a worker that dies between sending and recording the result leads to a second send.
 */

export const MAX_ATTEMPTS = 8;
/** Longer than any send timeout, so a lease only runs out when a worker died. */
const LEASE_MS = 60_000;
const BASE_DELAY_MS = 30_000;
const MAX_DELAY_MS = 6 * 60 * 60_000;
const CONCURRENCY = 5;

/** 30 s, 1 min, 2 min, ... with up to 20% jitter so that failures do not come back in one burst. */
export function retryDelayMs(attempts: number, random = Math.random()) {
  const delay = Math.min(BASE_DELAY_MS * 2 ** (attempts - 1), MAX_DELAY_MS);
  return Math.round(delay * (1 + random * 0.2));
}

type QueueRow = { readonly id: string; readonly attempts: number };

type QueueColumns = {
  status?: DeliveryStatus;
  attempts?: number | { increment: number };
  nextAttemptAt?: Date;
  lockedUntil?: Date | null;
  lastError?: string | null;
};

type DueRows = {
  readonly where: {
    status: DeliveryStatus;
    nextAttemptAt: { lte: Date };
    OR: Array<{ lockedUntil: null | { lt: Date } }>;
  };
  readonly orderBy: { nextAttemptAt: "asc" };
  readonly take: number;
};

export type SendResult<Columns> = {
  readonly ok: boolean;
  readonly error: string | null;
  /** Sending it again cannot help, so it is given up at once. */
  readonly isPermanent?: boolean;
  /** Further columns to store with the result. */
  readonly columns?: Columns;
};

export type DeliveryQueue<Row extends QueueRow, Columns extends object> = {
  findDue(query: DueRows): Promise<Row[]>;
  updateMany(query: { where: object; data: QueueColumns & Partial<Columns> }): Promise<{ count: number }>;
  send(row: Row): Promise<SendResult<Columns>>;
  onFailure?(row: Row, failure: { readonly attempts: number; readonly status: DeliveryStatus; readonly error: string | null }): void;
};

export type QueueSummary = {
  readonly delivered: number;
  /** Failed and scheduled for another attempt. */
  readonly retrying: number;
  readonly dead: number;
};

const isFree = (now: Date) => [{ lockedUntil: null }, { lockedUntil: { lt: now } }];

export async function deliverDue<Row extends QueueRow, Columns extends object>(
  queue: DeliveryQueue<Row, Columns>,
  batchSize: number,
): Promise<QueueSummary> {
  const now = new Date();
  const due = await queue.findDue({
    where: { status: DeliveryStatus.PENDING, nextAttemptAt: { lte: now }, OR: isFree(now) },
    orderBy: { nextAttemptAt: "asc" },
    take: batchSize,
  });

  const summary = { delivered: 0, retrying: 0, dead: 0 };
  const worker = async () => {
    for (let row = due.shift(); row; row = due.shift()) {
      const { id } = row;
      const claimedAt = new Date();
      const claim = await queue.updateMany({
        where: { id, status: DeliveryStatus.PENDING, attempts: row.attempts, OR: isFree(claimedAt) },
        data: { attempts: { increment: 1 }, lockedUntil: new Date(claimedAt.getTime() + LEASE_MS) } as QueueColumns &
          Partial<Columns>,
      });
      if (claim.count === 0) {
        continue;
      }

      const attempts = row.attempts + 1;
      const result = await queue.send(row);
      const status = result.ok
        ? DeliveryStatus.DELIVERED
        : result.isPermanent || attempts >= MAX_ATTEMPTS
          ? DeliveryStatus.DEAD
          : DeliveryStatus.PENDING;

      // `attempts` identifies this claim: if the lease ran out and another worker took over, its
      // result counts and this one is dropped.
      await queue.updateMany({
        where: { id, attempts, status: DeliveryStatus.PENDING },
        data: {
          ...result.columns,
          status,
          lockedUntil: null,
          lastError: result.error?.slice(0, 512) ?? null,
          ...(status === DeliveryStatus.PENDING ? { nextAttemptAt: new Date(Date.now() + retryDelayMs(attempts)) } : {}),
        } as QueueColumns & Partial<Columns>,
      });
      summary[status === DeliveryStatus.DELIVERED ? "delivered" : status === DeliveryStatus.DEAD ? "dead" : "retrying"] += 1;
      if (!result.ok) {
        queue.onFailure?.(row, { attempts, status, error: result.error });
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return summary;
}
