import { z } from "zod";

import { badGateway, unavailable } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { logger } from "@/lib/logger";
import { parseRateLimit } from "@/lib/ratelimit";

const bodySchema = z.object({ email: z.email("Please provide a valid email.").max(191).toLowerCase() });

type ProviderRequest = { url: string; authorization: string };

function resolveProvider(): ProviderRequest {
  const provider = (process.env.NEWSLETTER_PROVIDER ?? "").trim().toLowerCase();
  if (provider === "buttondown" && process.env.BUTTONDOWN_API_KEY) {
    return {
      url: "https://api.buttondown.email/v1/subscribers",
      authorization: `Token ${process.env.BUTTONDOWN_API_KEY}`,
    };
  }
  if (provider === "resend" && process.env.RESEND_API_KEY && process.env.RESEND_AUDIENCE_ID) {
    return {
      url: `https://api.resend.com/audiences/${process.env.RESEND_AUDIENCE_ID}/contacts`,
      authorization: `Bearer ${process.env.RESEND_API_KEY}`,
    };
  }
  throw unavailable("Newsletter provider is not configured.");
}

export const POST = route(
  {
    access: "public",
    body: bodySchema,
    rateLimit: {
      name: "subscribe",
      limit: parseRateLimit(process.env.SUBSCRIBE_RATE_LIMIT, 10),
      windowMs: parseRateLimit(process.env.SUBSCRIBE_RATE_LIMIT_WINDOW_MS, 60_000),
    },
    requiresDatabase: false,
  },
  async ({ body }) => {
    const provider = resolveProvider();
    let response: Response;
    try {
      response = await fetch(provider.url, {
        method: "POST",
        headers: { Authorization: provider.authorization, "Content-Type": "application/json" },
        body: JSON.stringify({ email: body.email }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      throw badGateway("Unable to subscribe right now.", { cause: error });
    }

    // 409 means already subscribed. Saying so would reveal who reads the newsletter.
    if (!response.ok && response.status !== 409) {
      logger.error({ status: response.status }, "Newsletter provider rejected a subscription");
      throw badGateway("Unable to subscribe right now.");
    }
    return { ok: true };
  },
);
