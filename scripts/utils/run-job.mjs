#!/usr/bin/env node
/**
 * Starts the jobs of a running site over HTTP:
 *
 *   APP_URL=https://example.com CRON_SECRET=... node scripts/utils/run-job.mjs run [--every <minutes>]
 *
 * "run" starts every job that is due. A name such as "newsletter" starts that one. With --every it
 * goes on forever, for places without cron. Jobs run inside the site, because only the site can
 * refresh its cached pages. APP_URL falls back to NEXT_PUBLIC_APP_URL.
 */
import { setTimeout as wait } from "node:timers/promises";

const TIMEOUT_MS = 120_000;

async function start(job) {
  const base = process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL;
  if (!base) {
    throw new Error("Set APP_URL to the address of the running site");
  }
  const response = await fetch(new URL(`/api/cron/${job}`, base), {
    method: "POST",
    headers: process.env.CRON_SECRET ? { Authorization: `Bearer ${process.env.CRON_SECRET}` } : {},
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${job} answered ${response.status}: ${text.slice(0, 500)}`);
  }
  console.log(`${job}: ${text}`);
}

const [job, option, minutes] = process.argv.slice(2);
const every = option === "--every" ? Number(minutes) : null;
if (!job || !/^[a-z-]+$/.test(job) || (option && !(every > 0))) {
  console.error("Usage: node scripts/utils/run-job.mjs <job> [--every <minutes>]");
  process.exit(1);
}
try {
  process.loadEnvFile();
} catch {
  // Without a .env file, everything comes from the environment.
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => process.exit(0));
}
do {
  const startedAt = Date.now();
  try {
    await start(job);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
  if (every) {
    await wait(Math.max(0, every * 60_000 - (Date.now() - startedAt)));
  }
} while (every);
