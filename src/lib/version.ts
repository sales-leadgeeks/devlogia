import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";

/** All of it is fixed by next.config.ts while building. */
export const buildInfo = {
  version: process.env.NEXT_PUBLIC_APP_VERSION ?? "development",
  commit: process.env.NEXT_PUBLIC_GIT_SHA ?? "unknown",
  builtAt: process.env.NEXT_PUBLIC_BUILD_TIME ?? null,
  /** The newest migration this build knows. */
  schema: process.env.NEXT_PUBLIC_SCHEMA_VERSION ?? "unknown",
} as const;

export type SchemaState = {
  /** The newest migration in the database. */
  readonly applied: string | null;
  /**
   * Whether the database has everything this build needs. A database that is ahead is fine, because
   * migrations only add things. Null when the database keeps no list, as SQLite for development.
   */
  readonly isCurrent: boolean | null;
  /** Started and never finished. */
  readonly unfinished: readonly string[];
};

export async function readSchemaState(expected: string = buildInfo.schema): Promise<SchemaState> {
  try {
    const rows = await prisma.$queryRaw<Array<{ migration_name: string; finished_at: Date | null; rolled_back_at: Date | null }>>`
      SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations ORDER BY migration_name
    `;
    const kept = rows.filter(({ rolled_back_at }) => rolled_back_at === null);
    const applied = kept.filter(({ finished_at }) => finished_at !== null).map(({ migration_name }) => migration_name);
    return {
      applied: applied.at(-1) ?? null,
      isCurrent: expected === "unknown" ? null : applied.includes(expected),
      unfinished: kept.filter(({ finished_at }) => finished_at === null).map(({ migration_name }) => migration_name),
    };
  } catch (error) {
    logger.debug({ err: error }, "The database has no list of migrations");
    // An empty MySQL database has none, and nothing else either.
    const mayHaveNone = expected === "unknown" || process.env.DATABASE_URL?.startsWith("file:");
    return { applied: null, isCurrent: mayHaveNone ? null : false, unfinished: [] };
  }
}
