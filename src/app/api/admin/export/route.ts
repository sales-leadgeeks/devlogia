import { z } from "zod";

import { route } from "@/lib/api/handler";
import { recordAuditLog } from "@/lib/audit";
import { exportArchive } from "@/lib/export/archive";
import { exportJson } from "@/lib/export/json";
import { flagSchema } from "@/lib/validations/common";

const querySchema = z.object({
  /** `zip` holds Markdown files. `json` is the older format with every column of the database. */
  format: z.enum(["zip", "json"]).default("json"),
  media: flagSchema,
});

export const maxDuration = 300;

export const GET = route({ access: "content:export", query: querySchema }, async ({ user, query: { format, media } }) => {
  await recordAuditLog({ userId: user.id, action: "content:export", meta: { format, media } });
  const date = new Date().toISOString().slice(0, 10);
  const isZip = format === "zip";
  return new Response(isZip ? exportArchive(media) : exportJson(), {
    headers: {
      "Content-Type": isZip ? "application/zip" : "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="devlogia-${isZip ? "export" : "backup"}-${date}.${format}"`,
    },
  });
});
