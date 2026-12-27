import type { SessionUser } from "@/lib/api/handler";
import { can } from "@/lib/rbac";
import { safeEqual } from "@/lib/security/constant-time";

/** A monitoring system with `METRICS_API_KEY`, or somebody who may see the metrics in the console. */
export function mayMonitor(request: Request, user: SessionUser | null) {
  const key = request.headers.get("x-metrics-key") ?? /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1] ?? null;
  return safeEqual(key, process.env.METRICS_API_KEY) || can(user, "metrics:view");
}
