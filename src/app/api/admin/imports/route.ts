import { z } from "zod";

import { route } from "@/lib/api/handler";
import { listImports } from "@/lib/admin/imports";
import { createImport } from "@/lib/import/upload";

const bodySchema = z.object({
  source: z.enum(["WORDPRESS", "GHOST", "MARKDOWN"]),
  fileName: z.string().trim().min(1).max(255),
  sizeBytes: z.number().int().min(1),
  /** Ghost leaves its own address out of its exports. */
  siteUrl: z
    .url({ protocol: /^https?$/, message: "Enter the whole address, with https://" })
    .max(512)
    .nullable()
    .default(null),
});

export const GET = route({ access: "content:import" }, async () => ({ imports: await listImports() }));

/** Announces a file. Its parts follow, and `read` finishes the upload. */
export const POST = route({ access: "content:import", body: bodySchema }, ({ user, body }) => createImport(user.id, body));
