import { z } from "zod";

import { route } from "@/lib/api/handler";
import { isDatabaseEnabled } from "@/lib/prisma";
import { recordLeave, recordView } from "@/lib/statistics/visits";

const id = z.uuid();

const bodySchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("view"), id, path: z.string().startsWith("/").max(500), referrer: z.string().max(2000).nullish() }),
  z.object({ type: z.literal("leave"), id, depth: z.number().int().min(0).max(100), seconds: z.number().int().min(0).max(3600) }),
]);

/** Pages report visits here. The answer never says whether a visit was counted. */
export const POST = route(
  { access: "public", body: bodySchema, maxBodyBytes: 4096, rateLimit: { name: "visits", limit: 120, windowMs: 60_000 }, requiresDatabase: false },
  async ({ request, body }) => {
    if (isDatabaseEnabled) {
      await (body.type === "view" ? recordView(request, body) : recordLeave(body));
    }
    return new Response(null, { status: 204 });
  },
);
