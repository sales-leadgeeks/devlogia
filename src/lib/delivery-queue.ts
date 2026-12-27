import { randomUUID } from "node:crypto";

import { DeliveryStatus } from "@prisma/client";

/**
 * Reliable delivery on top of a database table, shared by webhooks and email.
 *
 * Due rows are claimed with a lease, sent, and then marked delivered, rescheduled with exponential
 * backoff, or, after the last attempt, dead. Any number of workers may run at the same time: every
 * step changes a row only if it still is in the state the worker saw. Delivery is "at least once":
 * a worker that dies between sending and recording the result leads to a second send.
 */

/** The last one comes a good day after the first, so an outage over a night loses nothing. */
export const MAX_ATTEMPTS = 14;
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

type Store<Row extends QueueRow, Columns extends object> = Pick<DeliveryQueue<Row, Columns>, "findDue" | "updateMany" | "onFailure">;

const findDue = <Row extends QueueRow, Columns extends object>(queue: Store<Row, Columns>, batchSize: number) => {
  const now = new Date();
  return queue.findDue({
    where: { status: DeliveryStatus.PENDING, nextAttemptAt: { lte: now }, OR: isFree(now) },
    orderBy: { nextAttemptAt: "asc" },
    take: batchSize,
  });
};

/** Takes a row for this worker. False when another one was faster. */
async function claim<Row extends QueueRow, Columns extends object>(queue: Store<Row, Columns>, row: Row) {
  const now = new Date();
  const { count } = await queue.updateMany({
    where: { id: row.id, status: DeliveryStatus.PENDING, attempts: row.attempts, OR: isFree(now) },
    data: { attempts: { increment: 1 }, lockedUntil: new Date(now.getTime() + LEASE_MS) } as QueueColumns & Partial<Columns>,
  });
  return count === 1;
}

/** Stores the result of a claimed row and returns which counter it belongs to. */
async function record<Row extends QueueRow, Columns extends object>(
  queue: Store<Row, Columns>,
  row: Row,
  /** Including this one. Identifies the claim. */
  attempts: number,
  result: SendResult<Columns>,
  random?: number,
): Promise<keyof QueueSummary> {
  const status = result.ok
    ? DeliveryStatus.DELIVERED
    : result.isPermanent || attempts >= MAX_ATTEMPTS
      ? DeliveryStatus.DEAD
      : DeliveryStatus.PENDING;

  // `attempts` identifies this claim: if the lease ran out and another worker took over, its
  // result counts and this one is dropped.
  await queue.updateMany({
    where: { id: row.id, attempts, status: DeliveryStatus.PENDING },
    data: {
      ...result.columns,
      status,
      lockedUntil: null,
      lastError: result.error?.slice(0, 512) ?? null,
      ...(status === DeliveryStatus.PENDING ? { nextAttemptAt: new Date(Date.now() + retryDelayMs(attempts, random)) } : {}),
    } as QueueColumns & Partial<Columns>,
  });
  if (!result.ok) {
    queue.onFailure?.(row, { attempts, status, error: result.error });
  }
  return status === DeliveryStatus.DELIVERED ? "delivered" : status === DeliveryStatus.DEAD ? "dead" : "retrying";
}

/** Sends due rows one by one, a few at the same time. */
export async function deliverDue<Row extends QueueRow, Columns extends object>(
  queue: DeliveryQueue<Row, Columns>,
  batchSize: number,
): Promise<QueueSummary> {
  const due = await findDue(queue, batchSize);
  const summary = { delivered: 0, retrying: 0, dead: 0 };
  const worker = async () => {
    for (let row = due.shift(); row; row = due.shift()) {
      if (await claim(queue, row)) {
        summary[await record(queue, row, row.attempts + 1, await queue.send(row))] += 1;
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return summary;
}

type BatchRow = QueueRow & { readonly batchId: string | null };

type BatchQueue<Row extends BatchRow, Columns extends object> = Store<Row, Columns> & {
  /** The rows of a batch that still have to be sent, always in the same order. */
  findBatch(batchId: string): Promise<Row[]>;
  sendAll(rows: readonly Row[]): Promise<ReadonlyArray<SendResult<Columns>>>;
};

/** Takes the batch that is due first, or makes one of the rows that have none yet. */
async function claimBatch<Row extends BatchRow, Columns extends object>(queue: BatchQueue<Row, Columns>, batchSize: number) {
  const due = await findDue(queue, batchSize);
  if (due.length === 0) {
    return [];
  }
  const now = new Date();
  const batchId = due[0].batchId ?? randomUUID();
  const rows = due[0].batchId ? { batchId } : { batchId: null, id: { in: due.filter((row) => row.batchId === null).map(({ id }) => id) } };
  const { count } = await queue.updateMany({
    where: { ...rows, status: DeliveryStatus.PENDING, OR: isFree(now) },
    data: { batchId, attempts: { increment: 1 }, lockedUntil: new Date(now.getTime() + LEASE_MS) } as unknown as QueueColumns & Partial<Columns>,
  });
  return count === 0 ? [] : queue.findBatch(batchId);
}

/**
 * Sends due rows in one request, for receivers that take many at once. When nobody knows whether a
 * request arrived, exactly the same one is repeated. So the receiver can tell that it is no new one.
 */
export async function deliverDueTogether<Row extends BatchRow, Columns extends object>(
  queue: BatchQueue<Row, Columns>,
  batchSize: number,
): Promise<QueueSummary & { readonly claimed: number }> {
  const rows = await claimBatch(queue, batchSize);
  const summary = { delivered: 0, retrying: 0, dead: 0 };
  const results = rows.length > 0 ? await queue.sendAll(rows) : [];
  const random = Math.random();
  for (const [index, row] of rows.entries()) {
    summary[await record(queue, row, row.attempts, results[index], random)] += 1;
  }
  return { ...summary, claimed: rows.length };
}
