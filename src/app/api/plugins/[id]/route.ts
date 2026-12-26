import type { Prisma } from "@prisma/client";

import { notFound } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { recordAuditLog } from "@/lib/audit";
import { pluginUpdateSchema } from "@/lib/plugins/registry";
import { prisma } from "@/lib/prisma";
import { idParams } from "@/lib/validations/common";

const include = { extensions: true, _count: { select: { installs: true } } } satisfies Prisma.PluginInclude;

export const GET = route({ access: "marketplace:view", params: idParams }, async ({ params: { id } }) => {
  const plugin = await prisma.plugin.findUnique({ where: { id }, include });
  if (!plugin) {
    throw notFound("Plugin not found");
  }
  return { plugin };
});

export const PATCH = route(
  { access: "marketplace:publish", params: idParams, body: pluginUpdateSchema },
  async ({ user, params: { id }, body }) => {
    const plugin = await prisma.plugin.update({ where: { id }, data: body as Prisma.PluginUpdateInput, include });
    await recordAuditLog({ userId: user.id, action: "plugin:update", targetId: id, meta: { fields: Object.keys(body) } });
    return { plugin };
  },
);

export const DELETE = route({ access: "marketplace:manage", params: idParams }, async ({ user, params: { id } }) => {
  const plugin = await prisma.plugin.delete({ where: { id } });
  await recordAuditLog({ userId: user.id, action: "plugin:delete", targetId: id, meta: { slug: plugin.slug } });
  return { success: true };
});
