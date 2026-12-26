import { z } from "zod";

import { route } from "@/lib/api/handler";
import { createConnectOnboardingLink } from "@/lib/billing/accounts";
import { sameSiteUrlSchema } from "@/lib/validations/app-url";
import { idSchema } from "@/lib/validations/common";

const bodySchema = z.object({
  tenantId: idSchema,
  returnUrl: sameSiteUrlSchema,
  refreshUrl: sameSiteUrlSchema,
  email: z.email().max(191).optional(),
  businessName: z.string().trim().min(1).max(191).optional(),
  businessUrl: z.url().max(2048).optional(),
});

export const POST = route({ access: "billing:manage", body: bodySchema }, async ({ body }) => {
  const link = await createConnectOnboardingLink(body);
  return {
    url: link.url,
    expiresAt: link.expiresAt?.toISOString() ?? null,
    connectAccountId: link.connectAccountId,
  };
});
