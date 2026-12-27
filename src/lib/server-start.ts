import { subscribe } from "node:diagnostics_channel";
import type { IncomingMessage, ServerResponse } from "node:http";

import { trimEnvironment, validateEnvironment } from "@/lib/env";
import { logger } from "@/lib/logger";
import { withRequest } from "@/lib/logging/context";
import { recordRequest } from "@/lib/metrics";
import { getRedisUrl, initRedis, reportRedisRequiredButMissing } from "@/lib/redis";

/** Pages are measured as groups. API routes measure themselves, with their names. */
function pageGroup(path: string) {
  if (path.startsWith("/_next/") || path.startsWith("/uploads/") || /\.\w{2,5}$/.test(path)) {
    return "files";
  }
  return path === "/admin" || path.startsWith("/admin/") ? "console pages" : "public pages";
}

function measurePages() {
  const startedAt = new WeakMap<object, number>();
  subscribe("http.server.request.start", (message) => {
    startedAt.set((message as { request: IncomingMessage }).request, performance.now());
  });
  subscribe("http.server.response.finish", (message) => {
    const { request, response } = message as { request: IncomingMessage; response: ServerResponse };
    const start = startedAt.get(request);
    const path = (request.url ?? "/").split("?")[0];
    if (start !== undefined && !path.startsWith("/api/")) {
      recordRequest({ route: pageGroup(path), status: response.statusCode, durationMs: performance.now() - start });
    }
  });
}

/** Runs once, before the server answers its first request. */
export async function startServer() {
  trimEnvironment();
  validateEnvironment();
  if (process.env.SENTRY_DSN) {
    const { startSentry } = await import("@/lib/sentry/server");
    startSentry(process.env.SENTRY_DSN);
  }
  measurePages();
  if (getRedisUrl()) {
    void initRedis().catch((error: unknown) => logger.warn({ err: error }, "Failed to warm the Redis connection"));
  } else {
    reportRedisRequiredButMissing();
  }
}

type RenderRequest = { readonly path: string; readonly method: string; readonly headers: Readonly<Record<string, string | string[] | undefined>> };

/** The digest is what visitors see on the error page, so it connects their message with this line. */
export function logRenderError(error: unknown, { path, method, headers }: RenderRequest, route: string) {
  const requestId = String(headers["x-request-id"] ?? "unknown");
  withRequest({ requestId, method, path: path.split("?")[0] }, () => logger.error({ err: error, route }, "A page could not be rendered"));
}
