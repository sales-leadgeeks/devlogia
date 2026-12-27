import { route } from "@/lib/api/handler";
import { auth } from "@/lib/auth";
import { readHealth } from "@/lib/health";
import { mayMonitor } from "@/lib/security/monitoring";

/**
 * Whether the site works, for uptime monitors: 503 only when it does not. Everybody sees which part
 * has a problem. Versions and details are for those who may see the metrics.
 */
export const GET = route({ access: "public", requiresDatabase: false }, async ({ request }) => {
  const health = await readHealth();
  // Asked last, because checking a session waits for the database as well.
  const session = health.checks.database.status === "ok" ? await auth().catch(() => null) : null;
  const checks = Object.fromEntries(Object.entries(health.checks).map(([name, { status }]) => [name, { status }]));
  const body = mayMonitor(request, session?.user ?? null) ? health : { status: health.status, checks, checkedAt: health.checkedAt };
  return Response.json(body, { status: health.status === "error" ? 503 : 200 });
});
