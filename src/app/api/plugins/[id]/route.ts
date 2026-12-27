import { route } from "@/lib/api/handler";
import { deletePlugin, updatePlugin } from "@/lib/plugins/catalogue";
import { idParams } from "@/lib/validations/common";
import { pluginUpdateSchema } from "@/lib/validations/plugin";

export const PATCH = route({ access: "marketplace:publish", params: idParams, body: pluginUpdateSchema }, async ({ user, params: { id }, body }) => ({
  plugin: await updatePlugin(user, id, body),
}));

export const DELETE = route({ access: "marketplace:manage", params: idParams }, async ({ user, params: { id } }) => {
  await deletePlugin(user, id);
  return { success: true };
});
