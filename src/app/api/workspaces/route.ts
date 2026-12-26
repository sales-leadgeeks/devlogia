import { z } from "zod";

import { route } from "@/lib/api/handler";
import { createWorkspace, listWorkspaces } from "@/lib/collaboration/workspace";
import { idSchema, pageQuery } from "@/lib/validations/common";

export const GET = route(
  { access: "workspace:view", query: z.object({ tenantId: idSchema, ...pageQuery }) },
  async ({ query }) => listWorkspaces(query),
);

const createSchema = z.object({
  tenantId: idSchema,
  name: z.string().trim().min(3).max(191),
  slug: z.string().trim().min(3).max(191).optional(),
  createdBy: idSchema.optional(),
});

export const POST = route({ access: "workspace:manage", body: createSchema }, async ({ user, body }) => {
  const workspace = await createWorkspace({ ...body, createdBy: body.createdBy ?? user.id });
  return Response.json({ workspace }, { status: 201 });
});
