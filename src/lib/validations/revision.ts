import { z } from "zod";

import { idSchema } from "@/lib/validations/common";

export const revisionParams = z.object({ id: idSchema, revisionId: idSchema });

export const revisionListQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.iso.datetime().optional(),
});

export const revisionDiffQuery = z.object({ from: idSchema, to: idSchema });

export const restoreSchema = z.object({
  /** The version being replaced. Without it the current one is replaced, whatever it is. */
  expectedUpdatedAt: z.iso
    .datetime()
    .transform((value) => new Date(value))
    .optional(),
});
