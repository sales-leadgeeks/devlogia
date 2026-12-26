import { badRequest, unavailable } from "@/lib/api/errors";
import { readBodyBytes, route } from "@/lib/api/handler";
import { handleStripeEvent, parseStripeWebhook } from "@/lib/billing/stripe";
import { logger } from "@/lib/logger";
import { tenantConfig } from "@/lib/tenant";

/** Stripe's documented payloads stay far below this. */
const MAX_EVENT_BYTES = 1024 * 1024;

/** The endpoint to register in Stripe. Authenticated by the signature over the raw body. */
export const POST = route({ access: "public" }, async ({ request }) => {
  if (tenantConfig.billing.provider !== "stripe" || !tenantConfig.billing.stripeWebhookSecret) {
    throw unavailable("Stripe billing disabled");
  }

  const payload = Buffer.from(await readBodyBytes(request, MAX_EVENT_BYTES));
  let event: Awaited<ReturnType<typeof parseStripeWebhook>>;
  try {
    event = await parseStripeWebhook({ payload, signature: request.headers.get("stripe-signature") });
  } catch (error) {
    logger.warn({ err: error }, "Rejected a Stripe webhook");
    throw badRequest("Invalid webhook");
  }

  // Failures past this point answer 500, so Stripe delivers the event again.
  const result = await handleStripeEvent(event);
  return "plan" in result ? { status: result.status, plan: result.plan ?? null } : { status: result.status };
});
