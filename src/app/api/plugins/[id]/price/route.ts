import { z } from "zod";

import { route } from "@/lib/api/handler";
import { setPrice } from "@/lib/plugins/catalogue";
import { idParams } from "@/lib/validations/common";

/** Stripe takes at least about half a dollar. `cents` is the smallest unit of the currency. */
const bodySchema = z.object({
  price: z.object({ cents: z.number().int().min(50).max(99_999_999), currency: z.string().trim().toLowerCase().regex(/^[a-z]{3}$/, "Use a code such as usd") }).nullable(),
});

export const PUT = route({ access: "marketplace:manage", params: idParams, body: bodySchema }, async ({ user, params: { id }, body: { price } }) => {
  await setPrice(user, id, price);
  return { price };
});
