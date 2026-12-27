import { channel } from "node:diagnostics_channel";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { errorRateSince } from "../../scripts/metrics/metrics-sync";
import { readRequestMetrics, recordRequest, renderPrometheus, resetMetrics, routeLabel } from "@/lib/metrics";

beforeEach(resetMetrics);

test("addresses with values count as one route", () => {
  expect(routeLabel("/api/posts/42/comments", { id: "42" })).toBe("/api/posts/[id]/comments");
  expect(routeLabel("/uploads/a/b%20c", { path: ["a", "b c"] })).toBe("/uploads/[path]/[path]");
  expect(routeLabel("/api/posts", {})).toBe("/api/posts");
});

test("counts requests, errors and how long they took", () => {
  for (let index = 0; index < 98; index += 1) {
    recordRequest({ route: "/api/posts", status: index < 8 ? 404 : 200, durationMs: 40 });
  }
  recordRequest({ route: "/api/slow", status: 500, durationMs: 4_000 });
  recordRequest({ route: "/api/slow", status: 200, durationMs: 60_000 });
  expect(readRequestMetrics()).toMatchObject({
    requests: 100,
    errors: 1,
    errorRate: 0.01,
    // 60 seconds is above the last limit, so p99 is only known to be at most the limit of the 99th request.
    latencyMs: { p50: 50, p95: 50, p99: 5_000 },
    routes: [
      { route: "/api/posts", requests: 98, errors: 0, p95: 50 },
      { route: "/api/slow", requests: 2, errors: 1, p95: null },
    ],
  });
});

test("without requests there is nothing to say about them", () => {
  expect(readRequestMetrics()).toMatchObject({ requests: 0, errorRate: 0, latencyMs: { p50: null, p95: null, p99: null }, routes: [] });
});

describe("Prometheus", () => {
  test("has growing buckets, sums, queues and jobs", () => {
    recordRequest({ route: "/api/posts", status: 200, durationMs: 20 });
    recordRequest({ route: "/api/posts", status: 503, durationMs: 700 });
    const now = Date.now();
    const text = renderPrometheus(
      {
        queues: [{ name: 'E"mails', waiting: 3, failing: 1, oldestMinutes: 2, dead: 1 }],
        jobs: [
          { name: "cleanup", startedAt: new Date(now - 60_000), failures: 2 },
          { name: "imports", startedAt: null, failures: 0 },
        ],
      },
      now,
    );
    for (const line of [
      'devlogia_http_requests_total{route="/api/posts",status="2xx"} 1',
      'devlogia_http_requests_total{route="/api/posts",status="5xx"} 1',
      'devlogia_http_request_duration_seconds_bucket{route="/api/posts",le="0.025"} 1',
      'devlogia_http_request_duration_seconds_bucket{route="/api/posts",le="1"} 2',
      'devlogia_http_request_duration_seconds_bucket{route="/api/posts",le="+Inf"} 2',
      'devlogia_http_request_duration_seconds_sum{route="/api/posts"} 0.72',
      'devlogia_queue_waiting{queue="E\\"mails"} 3',
      'devlogia_queue_oldest_seconds{queue="E\\"mails"} 120',
      'devlogia_job_age_seconds{job="cleanup"} 60',
      'devlogia_job_failures{job="cleanup"} 2',
      "devlogia_database_up 1",
    ]) {
      expect(text.split("\n")).toContain(line);
    }
    // It never ran. The alert for a missing scheduler needs a number all the same.
    expect(text).toMatch(/devlogia_job_age_seconds\{job="imports"\} \d+/);
  });

  test("says when the database is down", () => {
    expect(renderPrometheus(null)).toContain("devlogia_database_up 0");
  });
});

test("pages are measured by group, API routes measure themselves", async () => {
  vi.stubEnv("REDIS_URL", "");
  vi.stubEnv("RATE_LIMIT_REDIS_URL", "");
  const { startServer } = await import("@/lib/server-start");
  await startServer();
  for (const url of ["/blog/hello?x=1", "/admin/posts", "/administrators", "/_next/static/a.js", "/icon.svg", "/api/posts"]) {
    const request = { url };
    channel("http.server.request.start").publish({ request });
    channel("http.server.response.finish").publish({ request, response: { statusCode: 200 } });
  }
  vi.unstubAllEnvs();
  const { routes } = readRequestMetrics();
  expect(Object.fromEntries(routes.map(({ route, requests }) => [route, requests]))).toEqual({ "public pages": 2, "console pages": 1, files: 2 });
});

test("the alert script looks at what is new, so a failure after a quiet month counts", () => {
  const snapshot = (uptimeSeconds: number, requests: number, errors: number) => ({ generatedAt: "", uptimeSeconds, requests, errors, requestsPerSecond: 0, errorRate: errors / requests, latencyMs: { p95: null } });
  const quiet = snapshot(1_000, 30_000, 0);
  expect(errorRateSince(null, quiet)).toBe(0);
  expect(errorRateSince(quiet, snapshot(1_300, 30_100, 100))).toBe(1);
  // Started again in between.
  expect(errorRateSince(quiet, snapshot(60, 100, 50))).toBe(0.5);
  expect(errorRateSince(quiet, quiet)).toBe(0);
});
