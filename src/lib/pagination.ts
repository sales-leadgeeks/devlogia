type CursorPayload = {
  readonly sortKey: string;
  readonly id: string;
};

export function encodeCursor(payload: CursorPayload): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

/** Null for anything this site did not make. Such a request gets the first page. */
export function decodeCursor(value: string | null | undefined): CursorPayload | null {
  if (!value) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    const { id, sortKey } = (parsed ?? {}) as Partial<CursorPayload>;
    return typeof id === "string" && typeof sortKey === "string" ? { id, sortKey } : null;
  } catch {
    return null;
  }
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
export async function findPage<Key extends string, Row extends { readonly id: string } & Record<Key, Date | null>>(options: {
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
  const sortKey = last?.[sortBy]?.toISOString();
  return { items, nextCursor: rows.length > limit && last && sortKey ? encodeCursor({ id: last.id, sortKey }) : null };
}
