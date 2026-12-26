import { z } from "zod";

import { forbidden } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { listPlugins, publishPlugin } from "@/lib/plugins/registry";
import { can } from "@/lib/rbac";
import { flagSchema, idSchema } from "@/lib/validations/common";

const querySchema = z.object({ tenantId: idSchema.optional(), includePrivate: flagSchema });

export const GET = route({ access: "session", query: querySchema }, async ({ user, query }) => {
  if (query.includePrivate && !can(user, "marketplace:manage")) {
    throw forbidden();
  }
  return { plugins: await listPlugins(query) };
});

export const POST = route(
  { access: "marketplace:publish", body: z.looseObject({ publisherTenantId: idSchema.optional() }) },
  async ({ user, body }) => {
    const plugin = await publishPlugin(body, { actorId: user.id, publisherTenantId: body.publisherTenantId });
    return Response.json({ plugin }, { status: 201 });
  },
);
