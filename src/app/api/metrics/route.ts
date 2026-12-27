import { z } from "zod";

import { readQueues } from "@/lib/admin/system";
import { unauthorized } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { listJobs } from "@/lib/jobs";
import { logger } from "@/lib/logger";
import { readRequestMetrics, renderPrometheus } from "@/lib/metrics";
import { isDatabaseEnabled } from "@/lib/prisma";
import { can } from "@/lib/rbac";
import { safeEqual } from "@/lib/security/constant-time";

async function readBackground() {
  if (!isDatabaseEnabled) {
    return null;
  }
  try {
    const [queues, jobs] = await Promise.all([readQueues(), listJobs()]);
    return { queues, jobs };
  } catch (error) {
    // The numbers of the process matter most when the database is down.
    logger.warn({ err: error }, "Metrics without queues and jobs");
    return null;
  }
}

/** For monitoring: JSON, or the text format of Prometheus with `?format=prometheus`. */
export const GET = route(
  { access: "optional", requiresDatabase: false, query: z.object({ format: z.enum(["json", "prometheus"]).default("json") }) },
  async ({ request, user, query: { format } }) => {
    const key = request.headers.get("x-metrics-key") ?? /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1] ?? null;
    if (!safeEqual(key, process.env.METRICS_API_KEY) && !can(user, "metrics:view")) {
      throw unauthorized();
    }
    const background = await readBackground();
    if (format === "prometheus") {
      return new Response(renderPrometheus(background), { headers: { "Content-Type": "text/plain; version=0.0.4; charset=utf-8" } });
    }
    return { ...readRequestMetrics(), isDatabaseUp: background !== null, queues: background?.queues ?? [], jobs: background?.jobs ?? [] };
  },
);
