import { Prisma } from "@prisma/client";

export type EncodedCursor = string;
export type CursorStack = (EncodedCursor | null)[];

type CursorPayload = {
  sortKey: string;
  id: string;
};

const STACK_NULL_TOKEN = "_";

export function encodeCursor(payload: CursorPayload): EncodedCursor {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeCursor(value: string | null | undefined): CursorPayload | null {
  if (!value) {
    return null;
  }

  try {
    const decoded = Buffer.from(value, "base64url").toString("utf8");
    const parsed = JSON.parse(decoded) as CursorPayload;
    if (typeof parsed.id === "string" && typeof parsed.sortKey === "string") {
      return parsed;
    }
    return null;
  } catch (error) {
    console.error("Failed to decode cursor", error);
    return null;
  }
}

export function parseCursorParam(param: string | string[] | undefined): EncodedCursor | null {
  if (!param) {
    return null;
  }
  const value = Array.isArray(param) ? param[0] : param;
  if (!value || value === "null" || value === STACK_NULL_TOKEN) {
    return null;
  }
  return value;
}

export function parseStackParam(param: string | string[] | undefined): CursorStack {
  if (!param) {
    return [];
  }
  const value = Array.isArray(param) ? param[0] : param;
  if (!value) {
    return [];
  }

  return value
    .split(".")
    .map((entry) => (entry === STACK_NULL_TOKEN ? null : entry))
    .filter((entry) => entry === null || typeof entry === "string");
}

export function serializeStack(stack: CursorStack): string | undefined {
  if (!stack.length) {
    return undefined;
  }

  return stack
    .map((entry) => (entry === null ? STACK_NULL_TOKEN : entry))
    .join(".");
}

export function serializeCursorValue(value: EncodedCursor | null): string | undefined {
  if (!value) {
    return undefined;
  }
  return value;
}

export function appendToStack(stack: CursorStack, value: EncodedCursor | null): CursorStack {
  return [...stack, value ?? null];
}

export function popStack(stack: CursorStack): CursorStack {
  if (!stack.length) {
    return [];
  }
  return stack.slice(0, -1);
}

export function clampLimit(
  raw: string | string[] | undefined,
  defaultValue: number,
  options: { min?: number; max?: number } = {},
) {
  const min = options.min ?? 1;
  const max = options.max ?? 50;

  const value = Array.isArray(raw) ? raw[0] : raw;
  const parsed = value ? Number.parseInt(value, 10) : Number.NaN;
  if (!Number.isFinite(parsed)) {
    return defaultValue;
  }

  return Math.min(Math.max(parsed, min), max);
}

export function buildCursorCondition(
  sortField: Prisma.Sql,
  cursor: CursorPayload | null,
) {
  if (!cursor) {
    return null;
  }

  return Prisma.sql`(${sortField} < ${new Date(cursor.sortKey)} OR (${sortField} = ${new Date(cursor.sortKey)} AND p."id" < ${
    cursor.id
  }))`;
}

type PageArguments = {
  readonly where: object;
  readonly orderBy: Array<Record<string, "desc">>;
  readonly take: number;
};

/**
 * One page of a list, newest first, in a stable order: rows with the same timestamp are ordered by
 * ID, so none is skipped or shown twice. `find` adds its own filters to the `where` it is given.
 */
export async function findPage<Key extends string, Row extends { readonly id: string } & Record<Key, Date>>(options: {
  readonly cursor?: string | null;
  readonly limit: number;
  readonly sortBy: Key;
  readonly find: (page: PageArguments) => Promise<Row[]>;
}): Promise<{ items: Row[]; nextCursor: string | null }> {
  const { limit, sortBy, find } = options;
  const after = decodeCursor(options.cursor);
  const date = after ? new Date(after.sortKey) : null;
  const where =
    after && date && !Number.isNaN(date.getTime())
      ? {
          AND: [
            // Redundant, but it lets MySQL start reading the index at the right place.
            { [sortBy]: { lte: date } },
            { OR: [{ [sortBy]: { lt: date } }, { id: { lt: after.id } }] },
          ],
        }
      : {};

  const rows = await find({ where, orderBy: [{ [sortBy]: "desc" }, { id: "desc" }], take: limit + 1 });
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return {
    items,
    nextCursor:
      rows.length > limit && last ? encodeCursor({ id: last.id, sortKey: last[sortBy].toISOString() }) : null,
  };
}
