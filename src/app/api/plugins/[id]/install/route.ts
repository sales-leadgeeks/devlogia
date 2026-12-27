import { z } from "zod";

import { route } from "@/lib/api/handler";
import { findOrganization } from "@/lib/organizations";
import { installPlugin, uninstallPlugin } from "@/lib/plugins/catalogue";
import { idParams, idSchema } from "@/lib/validations/common";

const body = z.object({ tenantId: idSchema.optional() });

export const POST = route({ access: "marketplace:manage", params: idParams, body }, async ({ user, params: { id }, body: { tenantId } }) => {
  await installPlugin(user, id, (await findOrganization(tenantId)).id);
  return { success: true };
});

export const DELETE = route({ access: "marketplace:manage", params: idParams, body }, async ({ user, params: { id }, body: { tenantId } }) => {
  await uninstallPlugin(user, id, (await findOrganization(tenantId)).id);
  return { success: true };
});
