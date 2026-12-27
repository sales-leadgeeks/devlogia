import { z } from "zod";

import { route } from "@/lib/api/handler";
import { listImportItems, loadProgress } from "@/lib/admin/imports";
import { recordAuditLog } from "@/lib/audit";
import { applyContentEffects } from "@/lib/cms/effects";
import { cancelImport, importOptionsSchema, retryImport, runImport, startImport } from "@/lib/import/run";
import { readImport } from "@/lib/import/upload";
import { flagSchema, idParams } from "@/lib/validations/common";

/** Large files take a while to read. Work on the entries is split into short requests. */
export const maxDuration = 60;
const RUN_BUDGET_MS = 8_000;

const querySchema = z.object({
  after: z.coerce.number().int().min(-1).default(-1),
  status: z.enum(["PENDING", "DONE", "SKIPPED", "FAILED"]).optional(),
  hasNotes: flagSchema,
});

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("read") }),
  z.object({ action: z.literal("start"), options: importOptionsSchema }),
  z.object({ action: z.literal("run") }),
  z.object({ action: z.literal("retry") }),
  z.object({ action: z.literal("cancel") }),
]);

export const GET = route(
  { access: "content:import", params: idParams, query: querySchema },
  async ({ params: { id }, query }) => ({ import: await loadProgress(id), ...(await listImportItems(id, query)) }),
);

export const POST = route({ access: "content:import", params: idParams, body: bodySchema }, async ({ user, params: { id }, body }) => {
  switch (body.action) {
    case "read":
      await readImport(id);
      break;
    case "start":
      await startImport(id, body.options);
      await recordAuditLog({ userId: user.id, action: "content:import", targetId: id, meta: body.options });
      break;
    case "run":
      applyContentEffects(await runImport(id, RUN_BUDGET_MS));
      break;
    case "retry":
      await retryImport(id);
      break;
    case "cancel":
      await cancelImport(id);
      break;
  }
  return { import: await loadProgress(id) };
});
