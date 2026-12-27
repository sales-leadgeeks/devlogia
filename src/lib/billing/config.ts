import Stripe from "stripe";

import { badGateway, unavailable } from "@/lib/api/errors";
import { logger } from "@/lib/logger";

/** Pinned, so that Stripe changes nothing until this code is ready for it. */
const API_VERSION: Stripe.LatestApiVersion = "2024-06-20";
const DEFAULT_FEE = 0.15;

const read = (name: string) => process.env[name]?.trim() || null;

export type BillingConfig = {
  readonly secretKey: string;
  /** One for each endpoint in Stripe. A second one is needed for connected accounts, and while a secret is replaced. */
  readonly webhookSecrets: readonly string[];
  /** The part of a price that the site keeps, from 0 to 1. */
  readonly feeShare: number;
  readonly hasAutomaticTax: boolean;
  /** Keys that start with "sk_test_" move no money. */
  readonly isTest: boolean;
};

/** Null while payments are not set up. Then nothing can be bought, and free plugins still work. */
export function billingConfig(): BillingConfig | null {
  const secretKey = read("STRIPE_SECRET_KEY");
  if (read("BILLING_PROVIDER")?.toLowerCase() !== "stripe" || !secretKey) {
    return null;
  }
  const fee = Number(read("PLATFORM_FEE_PCT") ?? DEFAULT_FEE);
  return {
    secretKey,
    webhookSecrets: (read("STRIPE_WEBHOOK_SECRET") ?? "").split(",").map((secret) => secret.trim()).filter(Boolean),
    feeShare: fee >= 0 && fee <= 1 ? fee : DEFAULT_FEE,
    hasAutomaticTax: read("STRIPE_AUTOMATIC_TAX") === "true",
    isTest: secretKey.startsWith("sk_test_"),
  };
}

export function requireBilling(): BillingConfig {
  const config = billingConfig();
  if (!config) {
    throw unavailable("Payments are not set up on this site.");
  }
  return config;
}

let client: { readonly secretKey: string; readonly stripe: Stripe } | null = null;

export function getStripe(): Stripe {
  const { secretKey } = requireBilling();
  if (client?.secretKey !== secretKey) {
    // Another address is for Stripe's own test server and for the tests of this site.
    const base = read("STRIPE_API_BASE_URL");
    const url = base ? new URL(base) : null;
    const stripe = new Stripe(secretKey, {
      apiVersion: API_VERSION,
      appInfo: { name: "Devlogia" },
      httpClient: Stripe.createFetchHttpClient((...input: Parameters<typeof fetch>) => fetch(...input)),
      ...(url ? { host: url.hostname, port: url.port, protocol: url.protocol === "http:" ? "http" : "https" } : {}),
    });
    client = { secretKey, stripe };
  }
  return client!.stripe;
}

/** Runs a request that somebody waits for. When Stripe refuses, its reason is what helps them. */
export async function askStripe<T>(request: (stripe: Stripe) => Promise<T>): Promise<T> {
  try {
    return await request(getStripe());
  } catch (error) {
    if (!(error instanceof Stripe.errors.StripeError)) {
      throw error;
    }
    logger.error({ type: error.type, code: error.code, requestId: error.requestId, reason: error.message }, "Stripe refused a request");
    // Problems with the key are for the person who runs the server.
    const isAboutInput = error instanceof Stripe.errors.StripeInvalidRequestError;
    throw badGateway(isAboutInput ? `Stripe says: ${error.message}` : "Stripe did not answer as expected. The log of the server says more.", { cause: error });
  }
}

/** The event in a delivery, or null when none of the secrets signed it. */
export function readStripeEvent(payload: Buffer, signature: string, secrets: readonly string[]): Stripe.Event | null {
  for (const secret of secrets) {
    try {
      return getStripe().webhooks.constructEvent(payload, signature, secret);
    } catch (error) {
      logger.debug({ reason: (error as Error).message }, "A Stripe secret does not fit");
    }
  }
  return null;
}
