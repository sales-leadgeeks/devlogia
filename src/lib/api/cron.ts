import { unauthorized } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { safeEqual } from "@/lib/security/constant-time";

/**
 * A scheduled job behind `CRON_SECRET`, sent as `Authorization: Bearer <secret>` or `X-Cron-Secret`.
 * Query parameters are not accepted: they end up in access logs. Without a configured secret the
 * job only runs outside production, for local testing.
 */
export function cronRoute(job: () => Promise<object>) {
  return route({ access: "public" }, async ({ request }) => {
    const secret = process.env.CRON_SECRET;
    const presented =
      /^Bearer\s+(.+)$/i.exec(request.headers.get("authorization") ?? "")?.[1] ?? request.headers.get("x-cron-secret");
    const allowed = secret ? safeEqual(presented, secret) : process.env.NODE_ENV !== "production";
    if (!allowed) {
      throw unauthorized();
    }

    return { success: true, ...(await job()), timestamp: new Date().toISOString() };
  });
}
