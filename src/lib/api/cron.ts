import { z } from "zod";

import { unauthorized } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { safeEqual } from "@/lib/security/constant-time";

/**
 * A scheduled job behind `CRON_SECRET`, sent as `Authorization: Bearer <secret>` or `X-Cron-Secret`.
 * Query parameters are not accepted: they end up in access logs. Without a configured secret the
 * job only runs outside production, for local testing.
 */
const paramsSchema = z.object({ job: z.string().max(64).optional() });

export function cronRoute(run: (params: z.infer<typeof paramsSchema>) => Promise<{ readonly success: boolean }>) {
  return route({ access: "public", params: paramsSchema }, async ({ request, params }) => {
    const secret = process.env.CRON_SECRET;
    const presented =
      /^Bearer\s+(.+)$/i.exec(request.headers.get("authorization") ?? "")?.[1] ?? request.headers.get("x-cron-secret");
    const allowed = secret ? safeEqual(presented, secret) : process.env.NODE_ENV !== "production";
    if (!allowed) {
      throw unauthorized();
    }

    const result = await run(params);
    // Schedulers notice a failure by the status, for example to send an email.
    return Response.json({ ...result, timestamp: new Date().toISOString() }, { status: result.success ? 200 : 500 });
  });
}
