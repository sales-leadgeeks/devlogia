import { z } from "zod";

import { route } from "@/lib/api/handler";
import { createMarketplaceCheckoutSession } from "@/lib/billing/stripe";
import { sameSiteUrlSchema } from "@/lib/validations/app-url";
import { idSchema } from "@/lib/validations/common";

const bodySchema = z.object({
  tenantId: idSchema,
  productId: idSchema,
  successUrl: sameSiteUrlSchema,
  cancelUrl: sameSiteUrlSchema,
  quantity: z.coerce.number().int().min(1).max(100).default(1),
  customerEmail: z.email().max(191).optional(),
});

export const POST = route({ access: "billing:checkout", body: bodySchema }, async ({ body }) => {
  const checkout = await createMarketplaceCheckoutSession(body);
  return Response.json(
    {
      id: checkout.id,
      url: checkout.url,
      expiresAt: checkout.expires_at ? new Date(checkout.expires_at * 1000).toISOString() : null,
    },
    { status: 201 },
  );
});
