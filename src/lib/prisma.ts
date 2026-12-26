import { PrismaClient } from "@prisma/client";

import { logger } from "@/lib/logger";
import { decrypt, encrypt, isEncrypted } from "@/lib/security/encryption";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };
const databaseUrl = process.env.DATABASE_URL ?? "";
const isFakeDatabaseUrl = databaseUrl.startsWith("fake://");
// Local SQLite development (scripts/database/local-db.mjs) sets PRISMA_SCHEMA to the SQLite schema,
// so the stub URL must match the generated client's provider.
const fallbackPrismaUrl = process.env.PRISMA_SCHEMA?.includes("sqlite")
  ? "file:./static.db"
  : "mysql://stub:stub@127.0.0.1:3306/devlogia_static";
let loggedSkipMessage = false;

const logSkipMessage = () => {
  if (!loggedSkipMessage) {
    console.warn("Skipping DB connect for static build");
    loggedSkipMessage = true;
  }
};

type WithExcerpt = { promptExcerpt?: unknown };

function encryptExcerpt<T extends WithExcerpt>(data: T): T {
  const excerpt = data.promptExcerpt;
  return typeof excerpt === "string" && !isEncrypted(excerpt)
    ? { ...data, promptExcerpt: encrypt("ai-audit", excerpt) }
    : data;
}

function readExcerpt(value: string) {
  if (!isEncrypted(value)) {
    // Written before encryption worked.
    return value;
  }
  try {
    return decrypt("ai-audit", value);
  } catch (error) {
    logger.warn({ err: error }, "An AI audit excerpt cannot be decrypted with the configured keys");
    return "[encrypted with a key that is no longer configured]";
  }
}

/**
 * Prompts can contain anything an author pastes, so the excerpts in `AIAuditLog` are encrypted on
 * every write and decrypted on read. Callers see plain text.
 */
function withEncryptedExcerpts(client: PrismaClient) {
  return client.$extends({
    query: {
      aIAuditLog: {
        create: ({ args, query }) => query({ ...args, data: encryptExcerpt(args.data) }),
        createMany: ({ args, query }) =>
          query({ ...args, data: Array.isArray(args.data) ? args.data.map(encryptExcerpt) : encryptExcerpt(args.data) }),
        update: ({ args, query }) => query({ ...args, data: encryptExcerpt(args.data) }),
        updateMany: ({ args, query }) => query({ ...args, data: encryptExcerpt(args.data) }),
        upsert: ({ args, query }) =>
          query({ ...args, create: encryptExcerpt(args.create), update: encryptExcerpt(args.update) }),
      },
    },
    result: {
      aIAuditLog: {
        promptExcerpt: {
          needs: { promptExcerpt: true },
          compute: ({ promptExcerpt }) => readExcerpt(promptExcerpt),
        },
      },
    },
    // The extension changes no types, but Prisma gives it one that its own helper types reject.
  }) as unknown as PrismaClient;
}

const prismaClient =
  globalForPrisma.prisma ??
  withEncryptedExcerpts(
    new PrismaClient({
      log: process.env.NODE_ENV === "development" ? ["query", "error", "warn"] : ["error"],
      datasources: isFakeDatabaseUrl ? { db: { url: fallbackPrismaUrl } } : undefined,
    }),
  );

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prismaClient;
}

void (async () => {
  try {
    if (isFakeDatabaseUrl) {
      throw new Error("fake-database-url");
    }

    await prismaClient.$connect();
  } catch {
    logSkipMessage();
  }
})();

export const isDatabaseEnabled = Boolean(databaseUrl) && !isFakeDatabaseUrl;

export const prisma = prismaClient;

type FindManyDelegate<T> = {
  findMany: (args?: unknown) => Promise<T[]>;
};

export async function safeFindMany<T = unknown>(
  model: keyof PrismaClient,
  args?: unknown,
): Promise<T[]> {
  if (!isDatabaseEnabled) {
    const reason = isFakeDatabaseUrl ? "static fallback" : "missing";
    console.warn(`[Devlogia] DATABASE_URL ${reason} — skipping query for ${String(model)}`);
    return [] as T[];
  }

  const delegate = prisma[model as keyof PrismaClient] as unknown;
  if (!delegate || typeof delegate !== "object") {
    console.warn(`[Devlogia] Prisma model ${String(model)} is unavailable on the client.`);
    return [] as T[];
  }

  const findMany = (delegate as FindManyDelegate<T>).findMany;
  if (typeof findMany !== "function") {
    console.warn(`[Devlogia] Prisma model ${String(model)} does not expose findMany.`);
    return [] as T[];
  }

  try {
    return (await (args === undefined ? findMany() : findMany(args))) ?? [];
  } catch (error) {
    console.warn(`[Devlogia] Failed to run findMany for ${String(model)}:`, error);
    return [] as T[];
  }
}

/** SQLite serves local development only. It has no full-text search. */
export const isSqlite = () => (process.env.DATABASE_URL ?? "").startsWith("file:");
