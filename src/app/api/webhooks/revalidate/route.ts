import { createHmac } from "node:crypto";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { badRequest, unauthorized, unavailable } from "@/lib/api/errors";
import { invalidInput, readBodyBytes, route } from "@/lib/api/handler";
import { revalidatePostPages } from "@/lib/cms/revalidate";
import { safeEqual } from "@/lib/security/constant-time";

const bodySchema = z.object({
  slug: z
    .string()
    .max(191)
    .regex(/^[a-z0-9-]+$/)
    .optional(),
});

/**
 * Refreshes cached pages. Callers prove themselves with an HMAC of the raw body, or with an API key
 * holding `webhooks:trigger`.
 */
export const POST = route(
  {
    access: "public",
    apiKeyScope: "webhooks:trigger",
    rateLimit: { name: "webhook-revalidate", limit: 60, windowMs: 60_000 },
    requiresDatabase: false,
  },
  async ({ request, apiKey }) => {
    const raw = new TextDecoder().decode(await readBodyBytes(request, 8 * 1024));

    if (!apiKey) {
      const secret = process.env.WEBHOOKS_SIGNING_SECRET;
      if (!secret) {
        throw unavailable("Webhook signing is not configured");
      }
      const expected = createHmac("sha256", secret).update(raw).digest("hex");
      if (!safeEqual(request.headers.get("x-devlogia-signature"), expected)) {
        throw unauthorized("Missing or invalid signature");
      }
    }

    let json: unknown;
    try {
      json = raw.trim() ? JSON.parse(raw) : {};
    } catch {
      throw badRequest("Request body must be valid JSON");
    }
    const body = bodySchema.safeParse(json);
    if (!body.success) {
      throw invalidInput(body.error);
    }

    if (body.data.slug) {
      revalidatePostPages([body.data.slug]);
    } else {
      revalidatePath("/");
    }
    return { revalidated: true };
  },
);
