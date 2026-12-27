import { z } from "zod";

import { route } from "@/lib/api/handler";
import { emailSchema } from "@/lib/validations/account";
import { idParams, idSchema, pageQuery } from "@/lib/validations/common";
import { addMember, changeMember, listMembers, removeMember } from "@/lib/workspaces";

const roleSchema = z.enum(["OWNER", "EDITOR", "VIEWER"]);

export const GET = route({ access: "workspace:view", params: idParams, query: z.object(pageQuery) }, ({ user, params: { id }, query }) => listMembers(user, id, query));

export const POST = route(
  {
    access: "workspace:view",
    params: idParams,
    body: z
      .object({ userId: idSchema.optional(), email: emailSchema.optional(), role: roleSchema.default("EDITOR") })
      .refine(({ userId, email }) => userId || email, { path: ["email"], message: "Enter the address of an account" }),
    // Answers whether an address has an account, so nobody should be able to try many.
    rateLimit: { name: "workspace-member", limit: 30, windowMs: 10 * 60_000, by: "user" },
  },
  async ({ user, params: { id }, body }) => Response.json({ member: await addMember(user, id, body) }, { status: 201 }),
);

export const PATCH = route(
  { access: "workspace:view", params: idParams, body: z.object({ userId: idSchema, role: roleSchema }) },
  async ({ user, params: { id }, body: { userId, role } }) => {
    await changeMember(user, id, userId, role);
    return { success: true };
  },
);

export const DELETE = route({ access: "workspace:view", params: idParams, body: z.object({ userId: idSchema }) }, async ({ user, params: { id }, body }) => {
  await removeMember(user, id, body.userId);
  return { success: true };
});
