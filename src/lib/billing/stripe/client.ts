import Stripe from "stripe";

import { unavailable } from "@/lib/api/errors";
import { tenantConfig } from "@/lib/tenant";

let stripeClient: Stripe | null = null;

const STRIPE_API_VERSION: Stripe.LatestApiVersion = "2024-06-20";

export function getStripeClient(): Stripe {
  if (!tenantConfig.billing.stripeSecretKey) {
    throw unavailable("Payments are not configured");
  }

  if (!stripeClient) {
    stripeClient = new Stripe(tenantConfig.billing.stripeSecretKey, {
      apiVersion: STRIPE_API_VERSION,
      appInfo: { name: "Devlogia Billing", version: "1.0.0" },
    });
  }

  return stripeClient;
}
