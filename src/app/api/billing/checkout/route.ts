import { z } from "zod";

import { route } from "@/lib/api/handler";
import { startCheckout } from "@/lib/billing/checkout";
import { findOrganization } from "@/lib/organizations";
import { idSchema } from "@/lib/validations/common";

/** Returns the address of Stripe's payment page for a plugin. */
export const POST = route(
  {
    access: "billing:checkout",
    body: z.object({ pluginId: idSchema, tenantId: idSchema.optional() }),
    rateLimit: { name: "checkout", limit: 20, windowMs: 10 * 60_000, by: "user" },
  },
  async ({ user, body: { pluginId, tenantId } }) => {
    const organization = await findOrganization(tenantId);
    return Response.json(await startCheckout(pluginId, { tenantId: organization.id, email: user.email }), { status: 201 });
  },
);
