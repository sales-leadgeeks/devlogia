/**
 * What this process answered since it started. On a platform with many short-lived processes these
 * numbers are only a sample, and the platform has better ones. The queues and jobs come from the
 * database and are right everywhere.
 */
import type { QueueState } from "@/lib/admin/system";
import type { JobState } from "@/lib/jobs";

/** Upper limits in milliseconds. The last bucket has no limit. */
const BUCKETS = [25, 50, 100, 250, 500, 1_000, 2_500, 5_000, 10_000] as const;
const STATUS_CLASSES = ["2xx", "3xx", "4xx", "5xx"] as const;
type StatusClass = (typeof STATUS_CLASSES)[number];

type RouteMetrics = { readonly buckets: number[]; totalMs: number; readonly statuses: Record<StatusClass, number> };
type Registry = { readonly startedAt: number; readonly routes: Map<string, RouteMetrics> };

/** Next.js bundles `instrumentation.ts` apart from the routes. Both write here. */
const store = globalThis as { __devlogiaMetrics?: Registry };
const registry = (): Registry => (store.__devlogiaMetrics ??= { startedAt: Date.now(), routes: new Map() });

export function resetMetrics() {
  store.__devlogiaMetrics = undefined;
}

const noCounts = (): number[] => [...BUCKETS, null].map(() => 0);

/** "/api/posts/[id]" for "/api/posts/42", so that every article does not become a route of its own. */
export function routeLabel(path: string, params: object) {
  const names = new Map(Object.entries(params).flatMap(([name, value]) => [value].flat().map((part) => [encodeURIComponent(String(part)), `[${name}]`] as const)));
  return path
    .split("/")
    .map((segment) => names.get(segment) ?? names.get(encodeURIComponent(segment)) ?? segment)
    .join("/");
}

export function recordRequest({ route, status, durationMs }: { readonly route: string; readonly status: number; readonly durationMs: number }) {
  const { routes } = registry();
  let metrics = routes.get(route);
  if (!metrics) {
    metrics = { buckets: noCounts(), totalMs: 0, statuses: { "2xx": 0, "3xx": 0, "4xx": 0, "5xx": 0 } };
    routes.set(route, metrics);
  }
  const bucket = BUCKETS.findIndex((limit) => durationMs <= limit);
  metrics.buckets[bucket === -1 ? BUCKETS.length : bucket] += 1;
  metrics.totalMs += durationMs;
  metrics.statuses[STATUS_CLASSES[Math.min(Math.max(Math.floor(status / 100), 2), 5) - 2]] += 1;
}

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

/** The limit of the bucket that holds this share of the requests. Null for "longer than the last limit", or without requests. */
function percentile(buckets: readonly number[], share: number): number | null {
  const wanted = Math.ceil(sum(buckets) * share);
  let seen = 0;
  const index = buckets.findIndex((count) => (seen += count) >= wanted && wanted > 0);
  return BUCKETS[index] ?? null;
}

export function readRequestMetrics(now = Date.now()) {
  const { startedAt, routes } = registry();
  const all = [...routes.values()];
  const buckets = noCounts().map((_, index) => sum(all.map((metrics) => metrics.buckets[index])));
  const requests = sum(buckets);
  const errors = sum(all.map(({ statuses }) => statuses["5xx"]));
  const uptimeSeconds = Math.round((now - startedAt) / 1_000);
  return {
    generatedAt: new Date(now).toISOString(),
    uptimeSeconds,
    requests,
    requestsPerSecond: uptimeSeconds > 0 ? requests / uptimeSeconds : 0,
    errors,
    errorRate: requests > 0 ? errors / requests : 0,
    /** Upper limits in milliseconds: "95% of the requests took at most this long". */
    latencyMs: { p50: percentile(buckets, 0.5), p95: percentile(buckets, 0.95), p99: percentile(buckets, 0.99) },
    routes: [...routes]
      .map(([route, metrics]) => ({ route, requests: sum(metrics.buckets), errors: metrics.statuses["5xx"], p95: percentile(metrics.buckets, 0.95) }))
      .sort((a, b) => b.requests - a.requests),
  };
}
export type RequestMetrics = ReturnType<typeof readRequestMetrics>;

const escapeLabel = (value: string) => value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n");
const labelsOf = (labels: Record<string, string>) => {
  const list = Object.entries(labels).map(([name, value]) => `${name}="${escapeLabel(value)}"`);
  return list.length > 0 ? `{${list.join(",")}}` : "";
};

type Sample = readonly [labels: Record<string, string>, value: number];
const block = (name: string, type: "counter" | "gauge", help: string, samples: readonly Sample[]) =>
  samples.length > 0 ? [`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`, ...samples.map(([labels, value]) => `${name}${labelsOf(labels)} ${value}`)] : [];

type QueueNumbers = Pick<QueueState, "name" | "waiting" | "failing" | "oldestMinutes" | "dead">;
type Background = { readonly queues: readonly QueueNumbers[]; readonly jobs: ReadonlyArray<Pick<JobState, "name" | "startedAt" | "failures">> };

/** The text format of Prometheus. */
export function renderPrometheus(background: Background | null, now = Date.now()): string {
  const { startedAt, routes } = registry();
  const name = "devlogia_http_request_duration_seconds";
  const histogram = [...routes].flatMap(([route, { buckets, totalMs }]) => {
    let seen = 0;
    const lines = buckets.map((count, index) => {
      seen += count;
      return `${name}_bucket${labelsOf({ route, le: BUCKETS[index] === undefined ? "+Inf" : String(BUCKETS[index] / 1_000) })} ${seen}`;
    });
    return [...lines, `${name}_sum${labelsOf({ route })} ${totalMs / 1_000}`, `${name}_count${labelsOf({ route })} ${seen}`];
  });
  const requests = [...routes].flatMap(([route, { statuses }]) =>
    STATUS_CLASSES.filter((status) => statuses[status] > 0).map((status): Sample => [{ route, status }, statuses[status]]),
  );
  const { queues, jobs } = background ?? { queues: [], jobs: [] };
  // A job that never ran is as old as this process. Without a number, an alert for a missing scheduler would stay silent.
  const ages = jobs.map(({ name: job, startedAt: ranAt }): Sample => [{ job }, Math.round((now - (ranAt?.getTime() ?? startedAt)) / 1_000)]);
  return [
    ...block("devlogia_uptime_seconds", "gauge", "Time since this process started.", [[{}, Math.round((now - startedAt) / 1_000)]]),
    ...block("devlogia_memory_bytes", "gauge", "Resident memory of this process.", [[{}, process.memoryUsage().rss]]),
    ...block("devlogia_http_requests_total", "counter", "Answered requests.", requests),
    ...(histogram.length > 0 ? [`# HELP ${name} Time to answer.`, `# TYPE ${name} histogram`, ...histogram] : []),
    ...block("devlogia_database_up", "gauge", "Whether the database answered.", [[{}, background ? 1 : 0]]),
    ...block("devlogia_queue_waiting", "gauge", "Not done yet.", queues.map(({ name: queue, waiting }) => [{ queue }, waiting])),
    ...block("devlogia_queue_failing", "gauge", "Of these, how many failed at least once.", queues.map(({ name: queue, failing }) => [{ queue }, failing])),
    ...block("devlogia_queue_oldest_seconds", "gauge", "How long the oldest entry has waited.", queues.map(({ name: queue, oldestMinutes }) => [{ queue }, (oldestMinutes ?? 0) * 60])),
    ...block("devlogia_queue_dead", "gauge", "Given up after all attempts.", queues.map(({ name: queue, dead }) => [{ queue }, dead])),
    ...block("devlogia_job_age_seconds", "gauge", "Time since a job started last, or since this process started when it never did.", ages),
    ...block("devlogia_job_failures", "gauge", "Failures of a job since it last worked.", jobs.map(({ name: job, failures }) => [{ job }, failures])),
    "",
  ].join("\n");
}
