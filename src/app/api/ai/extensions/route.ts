import { z } from "zod";

import { aiExtensionInputSchema, createAIExtension, listAIExtensions } from "@/lib/ai/extensions";
import { forbidden } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { can } from "@/lib/rbac";
import { flagSchema, idSchema, pageQuery } from "@/lib/validations/common";

const querySchema = z.object({ tenantId: idSchema, includeInactive: flagSchema, ...pageQuery });

export const GET = route({ access: "ai:extensions:view", query: querySchema }, async ({ user, query }) => {
  if (query.includeInactive && !can(user, "ai:extensions:manage")) {
    throw forbidden();
  }
  return listAIExtensions(query);
});

export const POST = route({ access: "ai:extensions:manage", body: aiExtensionInputSchema }, async ({ body }) =>
  Response.json({ extension: await createAIExtension(body) }, { status: 201 }),
);
