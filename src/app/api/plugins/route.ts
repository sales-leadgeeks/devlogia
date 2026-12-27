import { z } from "zod";

import { route } from "@/lib/api/handler";
import { findOrganization } from "@/lib/organizations";
import { addPlugin, listCatalogue } from "@/lib/plugins/catalogue";
import { can } from "@/lib/rbac";
import { idSchema, pageQuery } from "@/lib/validations/common";
import { pluginSchema } from "@/lib/validations/plugin";

const querySchema = z.object({ tenantId: idSchema.optional(), q: z.string().trim().max(200).optional(), ...pageQuery });

/** The catalogue as an organization sees it. Private plugins are only for people who manage plugins. */
export const GET = route({ access: "session", query: querySchema }, async ({ user, query: { tenantId, q, cursor, limit } }) => {
  const organization = await findOrganization(tenantId);
  const { entries, nextCursor } = await listCatalogue({ tenantId: organization.id, withPrivate: can(user, "marketplace:view"), search: q, cursor, limit });
  return { plugins: entries, nextCursor };
});

export const POST = route({ access: "marketplace:publish", body: pluginSchema }, async ({ user, body }) =>
  Response.json({ plugin: await addPlugin(user, body) }, { status: 201 }),
);
