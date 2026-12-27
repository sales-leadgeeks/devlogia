#!/usr/bin/env node
/**
 * Creates a NEW, uniquely named local database, applies the migrations and seeds it.
 *
 *   pnpm db:fresh [--name <database>] [--print-url]
 *
 * It never drops, resets or reuses a database: it refuses remote hosts and names that already
 * exist, so it cannot destroy data. DATABASE_URL (shell, then `.env`, then `.env.test`) only
 * supplies the server and credentials; the database it names is left untouched. A `file:` URL
 * creates a new SQLite file next to it instead.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { SQLITE_SCHEMA, loadEnvFileInto } from "./local-db.mjs";

export const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]", "mysql"];

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const NAME_PATTERN = /^[A-Za-z0-9_]{1,64}$/;

export class FreshDatabaseError extends Error {}

/** `<base>_fresh_<yyyymmddhhmmss>_<random>`, trimmed to MySQL's 64-character limit. */
export function uniqueDatabaseName(base, { now = new Date(), random = Math.random } = {}) {
  const stamp = now.toISOString().replace(/\D/g, "").slice(0, 14);
  const suffix = `_fresh_${stamp}_${Math.floor(random() * 36 ** 4).toString(36).padStart(4, "0")}`;
  return `${base.slice(0, 64 - suffix.length)}${suffix}`;
}

/**
 * Works out what would be created. Pure: throws instead of touching anything.
 *
 * @param {string | undefined} databaseUrl
 * @param {{ name?: string, now?: Date, random?: () => number }} [options]
 */
export function planFreshDatabase(databaseUrl, { name, now, random } = {}) {
  if (!databaseUrl) {
    throw new FreshDatabaseError("DATABASE_URL is not set. Copy .env.test or .env.example to .env first.");
  }
  if (name !== undefined && !NAME_PATTERN.test(name)) {
    throw new FreshDatabaseError(`Database name "${name}" must match ${NAME_PATTERN}.`);
  }

  if (databaseUrl.startsWith("file:")) {
    const current = databaseUrl.slice("file:".length).split("?")[0];
    const directory = path.posix.dirname(current);
    const base = path.posix.basename(current).replace(/\.db$/, "").replace(/[^A-Za-z0-9_]/g, "_") || "dev";
    const database = name ?? uniqueDatabaseName(base, { now, random });
    const file = path.posix.join(directory, `${database}.db`);
    return {
      provider: "sqlite",
      database,
      url: `file:${path.posix.isAbsolute(file) ? file : `./${file}`}`,
      // SQLite paths are relative to the generated schema.
      filePath: path.resolve(repoRoot, path.dirname(SQLITE_SCHEMA), file),
    };
  }

  let parsed;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new FreshDatabaseError("DATABASE_URL is not a valid URL.");
  }
  if (parsed.protocol !== "mysql:") {
    throw new FreshDatabaseError(`DATABASE_URL must use mysql:// or file: (got ${parsed.protocol}).`);
  }
  if (!LOCAL_HOSTS.includes(parsed.hostname)) {
    throw new FreshDatabaseError(
      `Refusing to create a database on "${parsed.hostname}". Allowed hosts: ${LOCAL_HOSTS.join(", ")}.`,
    );
  }

  const base = decodeURIComponent(parsed.pathname.slice(1)).replace(/[^A-Za-z0-9_]/g, "_") || "devlogia";
  const database = name ?? uniqueDatabaseName(base, { now, random });
  const withDatabase = (target) => {
    const url = new URL(parsed);
    url.pathname = `/${target}`;
    return url.toString();
  };

  return {
    provider: "mysql",
    database,
    url: withDatabase(database),
    // Every MySQL account can connect here, and nothing in it can be changed.
    adminUrl: withDatabase("information_schema"),
  };
}

function run(command, args, env, { quiet = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: repoRoot,
      env,
      // Keep stdout clean for --print-url; progress goes to stderr.
      stdio: ["ignore", quiet ? 2 : "inherit", "inherit"],
      shell: process.platform === "win32",
    });
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0
        ? resolve()
        : reject(new FreshDatabaseError(`"${[command, ...args].join(" ")}" exited with code ${code ?? 1}.`)),
    );
  });
}

async function createMysqlDatabase(plan) {
  const { PrismaClient } = await import("@prisma/client");
  const admin = new PrismaClient({ datasources: { db: { url: plan.adminUrl } } });
  try {
    // No IF NOT EXISTS: an existing database must be an error, never a target.
    await admin.$executeRawUnsafe(
      `CREATE DATABASE \`${plan.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    );
  } catch (error) {
    if (/1007|database exists/i.test(String(error?.message))) {
      throw new FreshDatabaseError(`Database "${plan.database}" already exists. Pick another --name.`);
    }
    throw error;
  } finally {
    await admin.$disconnect();
  }
}

/**
 * Creates, migrates and, unless `seed` is false, seeds the database. Returns the plan plus the environment to use it with.
 *
 * @param {{ env?: Record<string, string | undefined>, name?: string, quiet?: boolean, seed?: boolean }} [options]
 */
export async function createFreshDatabase({ env = process.env, name, quiet = false, seed = true } = {}) {
  const plan = planFreshDatabase(env.DATABASE_URL, { name });
  const childEnv = { ...env, DATABASE_URL: plan.url };
  delete childEnv.PRISMA_SCHEMA;

  if (plan.provider === "sqlite") {
    if (existsSync(plan.filePath)) {
      throw new FreshDatabaseError(`${plan.filePath} already exists. Pick another --name.`);
    }
    childEnv.PRISMA_SCHEMA = SQLITE_SCHEMA;
    await run(process.execPath, ["scripts/database/generate-sqlite-schema.mjs"], childEnv, { quiet });
    // The file is new, so a plain `db push` is enough; nothing is reset.
    await run("pnpm", ["exec", "prisma", "db", "push", "--skip-generate"], childEnv, { quiet });
    await run("pnpm", ["exec", "prisma", "generate"], childEnv, { quiet });
  } else {
    await createMysqlDatabase(plan);
    await run("pnpm", ["exec", "prisma", "migrate", "deploy"], childEnv, { quiet });
  }
  if (seed) {
    await run("pnpm", ["prisma:seed"], childEnv, { quiet });
  }

  return { ...plan, env: childEnv };
}

function parseArgs(argv) {
  const options = { name: undefined, printUrl: false };
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--name" && argv[index + 1]) options.name = argv[(index += 1)];
    else if (argv[index] === "--print-url") options.printUrl = true;
    else if (argv[index] !== "--") {
      throw new FreshDatabaseError("Usage: pnpm db:fresh [--name <database>] [--print-url]");
    }
  }
  return options;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  loadEnvFileInto(path.join(repoRoot, ".env"), process.env);
  loadEnvFileInto(path.join(repoRoot, ".env.test"), process.env);

  const created = await createFreshDatabase({ name: options.name, quiet: options.printUrl });
  if (options.printUrl) {
    console.log(created.url);
  } else {
    console.log(`\nCreated, migrated and seeded "${created.database}". To use it, set in .env:\n`);
    console.log(`DATABASE_URL="${created.url}"`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof FreshDatabaseError ? `db:fresh: ${error.message}` : error);
    process.exit(1);
  });
}
