import { route } from "@/lib/api/handler";
import { prisma } from "@/lib/prisma";
import { adminUserSelect, toAdminUser } from "@/lib/users/admin";

/** New accounts come from invites, see `/api/admin/invites`. */
export const GET = route({ access: "user:list" }, async () => {
  const users = await prisma.user.findMany({ orderBy: { createdAt: "asc" }, select: adminUserSelect });
  return { users: users.map(toAdminUser) };
});
