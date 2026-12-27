import { badRequest, unavailable } from "@/lib/api/errors";
import { readBodyBytes, route } from "@/lib/api/handler";
import { billingConfig, readStripeEvent } from "@/lib/billing/config";
import { handleStripeEvent } from "@/lib/billing/events";
import { logger } from "@/lib/logger";

/** Stripe's documented payloads stay far below this. */
const MAX_EVENT_BYTES = 1024 * 1024;

/** The address to register in Stripe. Authenticated by the signature over the raw body. */
export const POST = route({ access: "public" }, async ({ request }) => {
  const secrets = billingConfig()?.webhookSecrets ?? [];
  if (secrets.length === 0) {
    throw unavailable("Payments are not set up on this site.");
  }
  const payload = Buffer.from(await readBodyBytes(request, MAX_EVENT_BYTES));
  const event = readStripeEvent(payload, request.headers.get("stripe-signature") ?? "", secrets);
  if (!event) {
    logger.warn("Rejected a Stripe webhook without a valid signature");
    throw badRequest("Invalid webhook");
  }
  // Failures past this point answer 500, so Stripe delivers the event again.
  return { status: await handleStripeEvent(event) };
});
