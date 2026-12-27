import { z } from "zod";

import { LOCALES } from "@/i18n/config";
import { unavailable } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { deliverEmailsSoon, isEmailEnabled } from "@/lib/email";
import { requestSubscription } from "@/lib/newsletter/subscribers";
import { parseRateLimit } from "@/lib/ratelimit";
import { emailSchema } from "@/lib/validations/account";

const bodySchema = z.object({
  email: emailSchema,
  frequency: z.enum(["EVERY_POST", "WEEKLY"]).default("EVERY_POST"),
  locale: z.enum(LOCALES).default("en"),
  /** A field people cannot see. Programs fill it in. */
  website: z.string().max(200).optional(),
});

export const POST = route(
  {
    access: "public",
    body: bodySchema,
    rateLimit: {
      name: "subscribe",
      limit: parseRateLimit(process.env.SUBSCRIBE_RATE_LIMIT, 10),
      windowMs: parseRateLimit(process.env.SUBSCRIBE_RATE_LIMIT_WINDOW_MS, 60_000),
    },
  },
  async ({ body: { website, ...request } }) => {
    if (!isEmailEnabled()) {
      throw unavailable("The newsletter is not available right now.");
    }
    if (!website) {
      await requestSubscription(request);
      deliverEmailsSoon();
    }
    // Always the same answer. Anything else would reveal who reads the newsletter.
    return { ok: true };
  },
);
