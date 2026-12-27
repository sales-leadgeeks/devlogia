import { z } from "zod";

import { route } from "@/lib/api/handler";
import { startOnboarding } from "@/lib/billing/accounts";
import { findOrganization } from "@/lib/organizations";
import { idSchema } from "@/lib/validations/common";

/** Returns the address where Stripe asks an author for their bank account. */
export const POST = route(
  { access: "billing:manage", body: z.object({ tenantId: idSchema.optional() }), rateLimit: { name: "connect", limit: 10, windowMs: 10 * 60_000, by: "user" } },
  async ({ user, body: { tenantId } }) => startOnboarding((await findOrganization(tenantId)).id, user.email),
);
