/**
 * What the public may see, for posts and pages alike. Every public query uses this filter: pages,
 * feeds, sitemap, search, recommendations and the public API. Checking only the status would show
 * content whose date is still in the future.
 */
export function publiclyVisible(now: Date = new Date()) {
  return { status: "PUBLISHED", publishedAt: { lte: now } } as const;
}

/** Visible content dated within `[from, to)`. */
export function publiclyVisibleBetween(from: Date, to: Date, now: Date = new Date()) {
  return { status: "PUBLISHED", publishedAt: to <= now ? { gte: from, lt: to } : { gte: from, lte: now } } as const;
}

/** The same rule for a row that is already loaded. */
export function isPubliclyVisible(row: { status: string; publishedAt: Date | null }, now: Date = new Date()) {
  return row.status === "PUBLISHED" && row.publishedAt !== null && row.publishedAt <= now;
}
