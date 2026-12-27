import { z } from "zod";

import { conflict, notFound } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { recordAuditLog } from "@/lib/audit";
import { findPage } from "@/lib/pagination";
import { prisma } from "@/lib/prisma";
import { idParams, idSchema, pageQuery } from "@/lib/validations/common";

const include = { user: { select: { id: true, email: true, isActive: true } } } as const;

export const GET = route(
  { access: "workspace:view", params: idParams, query: z.object(pageQuery) },
  async ({ params: { id }, query }) => {
    const { items, nextCursor } = await findPage({
      ...query,
      sortBy: "joinedAt",
      find: (page) => prisma.workspaceMember.findMany({ ...page, where: { ...page.where, workspaceId: id }, include }),
    });
    return { members: items, nextCursor };
  },
);

const addSchema = z.object({ userId: idSchema, role: z.enum(["OWNER", "EDITOR", "VIEWER"]).default("EDITOR") });

export const POST = route(
  { access: "workspace:manage", params: idParams, body: addSchema },
  async ({ user, params: { id }, body }) => {
    const [workspace, invitee, existing] = await Promise.all([
      prisma.workspace.findUnique({ where: { id }, select: { id: true } }),
      prisma.user.findUnique({ where: { id: body.userId, deletedAt: null }, select: { id: true } }),
      prisma.workspaceMember.findFirst({ where: { workspaceId: id, userId: body.userId }, select: { id: true } }),
    ]);
    if (!workspace) {
      throw notFound("Workspace not found");
    }
    if (!invitee) {
      throw notFound("User not found");
    }
    if (existing) {
      throw conflict("User is already a member");
    }

    const member = await prisma.workspaceMember.create({ data: { workspaceId: id, ...body }, include });
    await recordAuditLog({ userId: user.id, action: "workspace:add_member", targetId: id, meta: body });
    return Response.json({ member }, { status: 201 });
  },
);

export const DELETE = route(
  { access: "workspace:manage", params: idParams, body: z.object({ userId: idSchema }) },
  async ({ user, params: { id }, body }) => {
    const { count } = await prisma.workspaceMember.deleteMany({ where: { workspaceId: id, userId: body.userId } });
    if (count === 0) {
      throw notFound("Member not found");
    }
    await recordAuditLog({ userId: user.id, action: "workspace:remove_member", targetId: id, meta: body });
    return { success: true };
  },
);
