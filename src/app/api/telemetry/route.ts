import { z } from "zod";

import { route } from "@/lib/api/handler";
import { isDatabaseEnabled, prisma } from "@/lib/prisma";

const scalar = z.union([z.string().max(2_000), z.number(), z.boolean(), z.null()]);

/**
 * Only the events the site sends, with flat values. Anything else an anonymous client could store
 * here would pollute reports that treat these rows as facts.
 */
const eventSchema = z.object({
  event: z.enum(["page-view", "page-session", "share", "feedback"]),
  timestamp: z.iso.datetime().optional(),
  payload: z
    .record(z.string().max(64), z.union([scalar, z.array(scalar).max(20)]))
    .refine((payload) => Object.keys(payload).length <= 20, "Too many fields")
    .default({}),
});

export const POST = route(
  {
    access: "public",
    body: eventSchema,
    maxBodyBytes: 8 * 1024,
    rateLimit: { name: "telemetry", limit: 120, windowMs: 60_000 },
    requiresDatabase: false,
  },
  async ({ body }) => {
    if (isDatabaseEnabled) {
      await prisma.auditLog.create({ data: { action: `telemetry:${body.event}`, meta: body } });
    }
    return Response.json({ status: "accepted" }, { status: 202 });
  },
);
