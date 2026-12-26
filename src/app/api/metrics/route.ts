import { unauthorized } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { getMetricsSnapshot } from "@/lib/metrics";
import { can } from "@/lib/rbac";
import { safeEqual } from "@/lib/security/constant-time";

export const GET = route({ access: "optional", requiresDatabase: false }, ({ request, user }) => {
  const hasKey = safeEqual(request.headers.get("x-metrics-key"), process.env.METRICS_API_KEY);
  if (!hasKey && !can(user, "metrics:view")) {
    throw unauthorized();
  }
  return getMetricsSnapshot();
});
