import { z } from "zod";

import { forbidden } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { listExtensions, registerExtension } from "@/lib/plugins/registry";
import { can } from "@/lib/rbac";
import { flagSchema, idSchema } from "@/lib/validations/common";

const querySchema = z.object({
  tenantId: idSchema.optional(),
  pluginId: idSchema.optional(),
  includePrivate: flagSchema,
});

export const GET = route({ access: "session", query: querySchema }, async ({ user, query }) => {
  if (query.includePrivate && !can(user, "marketplace:manage")) {
    throw forbidden();
  }
  return { extensions: await listExtensions(query) };
});

export const POST = route(
  { access: "marketplace:publish", body: z.looseObject({ publisherTenantId: idSchema.optional() }) },
  async ({ user, body }) => {
    const extension = await registerExtension(body, { actorId: user.id, publisherTenantId: body.publisherTenantId });
    return Response.json({ extension }, { status: 201 });
  },
);
