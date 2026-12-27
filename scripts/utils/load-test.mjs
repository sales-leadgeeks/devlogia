#!/usr/bin/env node
/**
 * A short load test of the main pages and routes, against a production build on this computer:
 *
 *   pnpm build && pnpm start
 *   node scripts/utils/load-test.mjs [--url http://127.0.0.1:3001] [--connections 20] [--seconds 5] [--max-p95 500]
 *
 * It asks for one address after the other, with many requests at a time, and fails when an answer is
 * an error or when the slowest 5% take longer than --max-p95 milliseconds. The limits per visitor
 * would stop it, so it sends INTERNAL_REQUEST_SECRET, which the server needs as well. It refuses
 * other computers: use --allow-remote only for a site of yours that nobody is using.
 */
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: {
    url: { type: "string", default: "http://127.0.0.1:3001" },
    connections: { type: "string", default: "20" },
    seconds: { type: "string", default: "5" },
    "max-p95": { type: "string", default: "500" },
    "allow-remote": { type: "boolean", default: false },
  },
});
const [connections, seconds, maxP95] = [Number(values.connections), Number(values.seconds), Number(values["max-p95"])];
const headers = process.env.INTERNAL_REQUEST_SECRET ? { "x-devlogia-internal": process.env.INTERNAL_REQUEST_SECRET } : {};

if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(values.url).hostname) && !values["allow-remote"]) {
  console.error("This would put load on another computer. Add --allow-remote if that is what you want.");
  process.exit(1);
}

const get = (path) => fetch(new URL(path, values.url), { headers, redirect: "manual" });

async function measure(path) {
  const times = [];
  const problems = new Map();
  const end = performance.now() + seconds * 1_000;
  const startedAt = performance.now();
  await Promise.all(
    Array.from({ length: connections }, async () => {
      while (performance.now() < end) {
        const started = performance.now();
        const status = await get(path).then(
          async (response) => (await response.arrayBuffer(), response.status),
          (error) => error.cause?.code ?? error.message,
        );
        times.push(performance.now() - started);
        if (status !== 200) {
          problems.set(status, (problems.get(status) ?? 0) + 1);
        }
      }
    }),
  );
  times.sort((a, b) => a - b);
  const at = (share) => Math.round(times[Math.min(times.length - 1, Math.floor(times.length * share))]);
  return { path, perSecond: Math.round(times.length / ((performance.now() - startedAt) / 1_000)), p50: at(0.5), p95: at(0.95), p99: at(0.99), problems: [...problems].map(([status, count]) => `${count}× ${status}`).join(", ") };
}

const sitemap = await (await get("/sitemap.xml")).text();
const article = /<loc>[^<]*(\/blog\/(?!tags|series|archive|authors)[^<]+)<\/loc>/.exec(sitemap)?.[1];
const paths = ["/", "/blog", ...(article ? [article] : []), "/search?q=database", "/feed.xml", "/api/posts", "/api/health"];

const results = [];
for (const path of paths) {
  // The first visit renders and caches a page. That is not what visitors usually wait for.
  await (await get(path)).arrayBuffer();
  results.push(await measure(path));
}
console.table(Object.fromEntries(results.map(({ path, perSecond, p50, p95, p99, problems }) => [path, { "per second": perSecond, "p50 ms": p50, "p95 ms": p95, "p99 ms": p99, problems }])));

const failed = results.filter(({ p95, problems }) => problems || p95 > maxP95);
if (failed.length > 0) {
  console.error(`Too slow, or with errors: ${failed.map(({ path }) => path).join(", ")}`);
  process.exit(1);
}
