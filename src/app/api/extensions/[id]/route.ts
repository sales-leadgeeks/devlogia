import type { Prisma } from "@prisma/client";

import { notFound } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { recordAuditLog } from "@/lib/audit";
import { extensionUpdateSchema } from "@/lib/plugins/registry";
import { prisma } from "@/lib/prisma";
import { idParams } from "@/lib/validations/common";

const include = {
  plugin: { select: { id: true, name: true, slug: true, visibility: true } },
  _count: { select: { usages: true } },
} satisfies Prisma.ExtensionInclude;

export const GET = route({ access: "marketplace:view", params: idParams }, async ({ params: { id } }) => {
  const extension = await prisma.extension.findUnique({ where: { id }, include });
  if (!extension) {
    throw notFound("Extension not found");
  }
  return { extension };
});

export const PATCH = route(
  { access: "marketplace:publish", params: idParams, body: extensionUpdateSchema },
  async ({ user, params: { id }, body }) => {
    const extension = await prisma.extension.update({
      where: { id },
      data: body as Prisma.ExtensionUncheckedUpdateInput,
      include,
    });
    await recordAuditLog({
      userId: user.id,
      action: "extension:update",
      targetId: id,
      meta: { fields: Object.keys(body) },
    });
    return { extension };
  },
);

export const DELETE = route({ access: "marketplace:manage", params: idParams }, async ({ user, params: { id } }) => {
  const extension = await prisma.extension.delete({ where: { id } });
  await recordAuditLog({ userId: user.id, action: "extension:delete", targetId: id, meta: { key: extension.key } });
  return { success: true };
});
