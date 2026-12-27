import { z } from "zod";

import { route } from "@/lib/api/handler";
import { slugify } from "@/lib/utils";
import { idParams } from "@/lib/validations/common";
import { deleteWorkspace, getWorkspace, updateWorkspace } from "@/lib/workspaces";

const updateSchema = z
  .object({
    name: z.string().trim().min(3).max(191).optional(),
    slug: z.string().trim().min(3).max(191).transform(slugify).pipe(z.string().min(3)).optional(),
  })
  .refine((body) => body.name !== undefined || body.slug !== undefined, "Send a name or a slug to change");

export const GET = route({ access: "workspace:view", params: idParams }, async ({ user, params: { id } }) => ({ workspace: await getWorkspace(user, id) }));

/** Owners of the workspace may do this too, so the service decides. */
export const PATCH = route({ access: "workspace:view", params: idParams, body: updateSchema }, async ({ user, params: { id }, body }) => ({
  workspace: await updateWorkspace(user, id, body),
}));

export const DELETE = route({ access: "workspace:view", params: idParams }, async ({ user, params: { id } }) => {
  await deleteWorkspace(user, id);
  return { success: true };
});
