#!/usr/bin/env node
/**
 * Triggers the scheduled jobs of a running deployment over HTTP, for system cron and CI schedules:
 *
 *   APP_URL=https://example.com CRON_SECRET=... node scripts/utils/run-job.mjs run
 *
 * "run" starts every job that is due. A name such as "newsletter" starts that one.
 *
 * Jobs run inside the app because only the app can refresh its cached pages. APP_URL falls back to
 * NEXT_PUBLIC_APP_URL.
 */
import { fileURLToPath } from "node:url";
import path from "node:path";

import { loadEnvFileInto } from "../database/local-db.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

async function main() {
  const job = process.argv[2];
  if (!job || !/^[a-z-]+$/.test(job)) {
    throw new Error("Usage: node scripts/utils/run-job.mjs <job>");
  }
  loadEnvFileInto(path.join(repoRoot, ".env"), process.env);
  const base = process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL;
  if (!base) {
    throw new Error("Set APP_URL to the address of the running app");
  }

  const response = await fetch(new URL(`/api/cron/${job}`, base), {
    method: "POST",
    headers: process.env.CRON_SECRET ? { Authorization: `Bearer ${process.env.CRON_SECRET}` } : {},
    signal: AbortSignal.timeout(120_000),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${job} answered ${response.status}: ${text.slice(0, 500)}`);
  }
  console.log(`${job}: ${text}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
