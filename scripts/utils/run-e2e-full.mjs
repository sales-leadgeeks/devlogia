#!/usr/bin/env node
/**
 * Full E2E run: starts MySQL when Docker is available, creates a fresh migrated and seeded
 * database, then runs Playwright against it. Exits non-zero whenever the specs did not run.
 *
 * The database is always a new local one (see scripts/database/db-fresh.mjs), so pointing
 * DATABASE_URL at a shared server can never wipe it. Extra arguments go to Playwright.
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { checkDatabaseConnection } from "../database/check-db.mjs";
import { FreshDatabaseError, createFreshDatabase, planFreshDatabase } from "../database/db-fresh.mjs";
import { loadEnvFileInto } from "../database/local-db.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Exit code of a finished child process. A process that never started or was killed failed. */
export function exitCodeOf(result) {
  return result.error ? 1 : (result.status ?? 1);
}

function runCommand(command, args, env = process.env) {
  const result = spawnSync(command, args, { stdio: "inherit", shell: process.platform === "win32", env });
  if (result.error) {
    console.error(result.error.message);
  }
  return exitCodeOf(result);
}

async function waitForDatabase(attempts = 30) {
  for (let attempt = 1; ; attempt += 1) {
    const status = await checkDatabaseConnection();
    if (status.ok || attempt >= attempts) {
      return status;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

async function main() {
  process.chdir(repoRoot);
  loadEnvFileInto(".env", process.env);
  loadEnvFileInto(".env.test", process.env);

  // Fail on an unusable DATABASE_URL before starting anything.
  const { provider } = planFreshDatabase(process.env.DATABASE_URL);

  if (provider === "mysql") {
    const alreadyUp = (await checkDatabaseConnection()).ok;
    const started = alreadyUp || runCommand("pnpm", ["db:up"]) === 0;
    const { ok, host, port } = await waitForDatabase(started ? 30 : 1);
    if (!ok) {
      console.error(
        `MySQL is unreachable at ${host}:${port}, so no E2E spec ran. Start it with "pnpm db:up", or use SQLite by setting DATABASE_URL="file:./dev.db" in .env.`,
      );
      return 1;
    }
  }

  if (process.env.PLAYWRIGHT_INSTALL_DEPS === "1" || process.env.PLAYWRIGHT_INSTALL_BROWSERS === "1") {
    const withDeps = process.env.PLAYWRIGHT_INSTALL_DEPS === "1" ? ["--with-deps"] : [];
    const installed = runCommand("pnpm", ["exec", "playwright", "install", ...withDeps, "chromium"]);
    if (installed !== 0) {
      return installed;
    }
  }

  const { database, env } = await createFreshDatabase();
  console.log(`Running Playwright against the fresh database "${database}".`);
  return runCommand("pnpm", ["exec", "playwright", "test", ...process.argv.slice(2).filter((arg) => arg !== "--")], env);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      console.error(error instanceof FreshDatabaseError ? error.message : error);
      process.exit(1);
    },
  );
}
