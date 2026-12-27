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
/**
 * Without a limit, a query on a connection that a failover or a firewall cut silently waits for a
 * quarter of an hour, and the pool stays empty although the database is back.
 */
const SOCKET_TIMEOUT_SECONDS = "20";

export function withSocketTimeout(url: string) {
  if (!url.startsWith("mysql://") || !URL.canParse(url)) {
    return url;
  }
  const parsed = new URL(url);
  if (!parsed.searchParams.has("socket_timeout")) {
    parsed.searchParams.set("socket_timeout", SOCKET_TIMEOUT_SECONDS);
  }
  return parsed.toString();
}

let loggedSkipMessage = false;

const logSkipMessage = () => {
  if (!loggedSkipMessage) {
    logger.info("No DATABASE_URL, so nothing is read from a database");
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

const MAX_TRIES = 4;
const isDeadlock = (error: unknown) => (error as { code?: unknown } | null)?.code === "P2034";

type Transaction = (work: unknown, options?: unknown) => Promise<unknown>;

/**
 * When two transactions wait for each other, the database takes one of them back completely and asks
 * to repeat it. That is nobody's mistake: it happens when somebody publishes while the newsletter job
 * runs. So nobody should have to hear about it. Functions passed to `$transaction` may therefore run
 * more than once, and must not do anything outside of the database.
 */
function withRepeatedTransactions(client: PrismaClient) {
  const start = client.$transaction.bind(client) as Transaction;
  const repeat: Transaction = async (work, options) => {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await start(work, options);
      } catch (error) {
        // A list of queries cannot be started twice.
        if (typeof work !== "function" || !isDeadlock(error) || attempt === MAX_TRIES) {
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, Math.random() * 40 * attempt));
      }
    }
  };
  return Object.assign(client, { $transaction: repeat });
}

const prismaClient =
  globalForPrisma.prisma ??
  withRepeatedTransactions(
    withEncryptedExcerpts(
      new PrismaClient({
        log: process.env.NODE_ENV === "development" ? ["query", "error", "warn"] : ["error"],
        datasources: { db: { url: isFakeDatabaseUrl || !databaseUrl ? fallbackPrismaUrl : withSocketTimeout(databaseUrl) } },
      }),
    ),
  );

// Pages and API routes are separate bundles. Without this, each would have a pool of its own.
globalForPrisma.prisma = prismaClient;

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

/** SQLite serves local development only. It has no full-text search. */
export const isSqlite = () => (process.env.DATABASE_URL ?? "").startsWith("file:");
