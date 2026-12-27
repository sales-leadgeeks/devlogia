import { z } from "zod";

import { route } from "@/lib/api/handler";
import { findOrganization } from "@/lib/organizations";
import { idSchema, pageQuery } from "@/lib/validations/common";
import { createWorkspace, listWorkspaces } from "@/lib/workspaces";

const nameSchema = z.string().trim().min(3).max(191);

/** Managers see every workspace, everybody else those they belong to. */
export const GET = route(
  { access: "workspace:view", query: z.object({ tenantId: idSchema.optional(), search: z.string().trim().max(191).optional(), ...pageQuery }) },
  ({ user, query }) => listWorkspaces(user, query),
);

export const POST = route(
  { access: "workspace:manage", body: z.object({ tenantId: idSchema.optional(), name: nameSchema, slug: nameSchema.optional() }) },
  async ({ user, body: { tenantId, ...workspace } }) => {
    const organization = await findOrganization(tenantId);
    return Response.json({ workspace: await createWorkspace(user, { tenantId: organization.id, ...workspace }) }, { status: 201 });
  },
);
