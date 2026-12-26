import bcrypt from "bcrypt";
import { z } from "zod";

import { conflict } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { toRoleName } from "@/lib/roles";
import { adminUserSelect, assertCanAssign, toAdminUser } from "@/lib/users/admin";

const createSchema = z.object({
  email: z.email().max(191).toLowerCase(),
  password: z.string().min(6).max(200),
  role: z.enum(["tenantAdmin", "admin", "editor", "writer", "viewer"]),
});

export const GET = route({ access: "user:list" }, async () => {
  const users = await prisma.user.findMany({ orderBy: { createdAt: "asc" }, select: adminUserSelect });
  return { users: users.map(toAdminUser) };
});

export const POST = route({ access: "user:create", body: createSchema }, async ({ user, body }) => {
  assertCanAssign(user, body.role);

  if (await prisma.user.findUnique({ where: { email: body.email }, select: { id: true } })) {
    throw conflict("Email already exists");
  }

  const created = await prisma.user.create({
    data: {
      email: body.email,
      passwordHash: await bcrypt.hash(body.password, 10),
      isActive: true,
      roles: { create: { role: { connect: { name: toRoleName(body.role) } } } },
    },
    select: adminUserSelect,
  });
  await recordAuditLog({
    userId: user.id,
    action: "user:create",
    targetId: created.id,
    meta: { role: body.role },
  });

  return { user: toAdminUser(created) };
});
