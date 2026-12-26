import type { Prisma } from "@prisma/client";
import { z } from "zod";

import { notFound } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { slugify } from "@/lib/utils";
import { idParams } from "@/lib/validations/common";

const include = {
  creator: { select: { id: true, email: true } },
  members: { include: { user: { select: { id: true, email: true } } } },
  sessions: { where: { active: true }, include: { presence: true } },
} satisfies Prisma.WorkspaceInclude;

const updateSchema = z
  .object({
    name: z.string().trim().min(3).max(191).optional(),
    slug: z.string().trim().min(3).max(191).transform(slugify).pipe(z.string().min(3)).optional(),
  })
  .refine((body) => body.name !== undefined || body.slug !== undefined, "No updatable fields provided");

export const GET = route({ access: "workspace:view", params: idParams }, async ({ params: { id } }) => {
  const workspace = await prisma.workspace.findUnique({ where: { id }, include });
  if (!workspace) {
    throw notFound("Workspace not found");
  }
  return { workspace };
});

export const PATCH = route(
  { access: "workspace:manage", params: idParams, body: updateSchema },
  async ({ user, params: { id }, body }) => {
    const workspace = await prisma.workspace.update({ where: { id }, data: body, include });
    await recordAuditLog({ userId: user.id, action: "workspace:update", targetId: id, meta: body });
    return { workspace };
  },
);

export const DELETE = route({ access: "workspace:manage", params: idParams }, async ({ user, params: { id } }) => {
  const workspace = await prisma.workspace.delete({ where: { id } });
  await recordAuditLog({ userId: user.id, action: "workspace:delete", targetId: id, meta: { slug: workspace.slug } });
  return { success: true };
});
