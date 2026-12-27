import { z } from "zod";

import { readBodyBytes, route } from "@/lib/api/handler";
import { addPart, PART_BYTES } from "@/lib/import/upload";
import { idParams } from "@/lib/validations/common";

const params = idParams.extend({ index: z.coerce.number().int().min(0).max(1000) });

export const PUT = route({ access: "content:import", params }, async ({ request, params: { id, index } }) => {
  await addPart(id, index, new Uint8Array(await readBodyBytes(request, PART_BYTES)));
  return { ok: true };
});
