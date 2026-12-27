import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { billingConfig, requireBilling } from "@/lib/billing/config";

beforeEach(() => {
  for (const name of ["BILLING_PROVIDER", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "PLATFORM_FEE_PCT", "STRIPE_AUTOMATIC_TAX"]) {
    vi.stubEnv(name, "");
  }
});
afterEach(() => vi.unstubAllEnvs());

test("payments are off without a provider and its key", () => {
  expect(billingConfig()).toBeNull();
  vi.stubEnv("BILLING_PROVIDER", "stripe");
  expect(billingConfig()).toBeNull();
  expect(() => requireBilling()).toThrow("Payments are not set up");
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_1");
  expect(billingConfig()).toEqual({ secretKey: "sk_test_1", webhookSecrets: [], feeShare: 0.15, hasAutomaticTax: false, isTest: true });
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_live_1");
  expect(billingConfig()?.isTest).toBe(false);
});

test("a fee that makes no sense falls back to the default", () => {
  vi.stubEnv("BILLING_PROVIDER", "stripe");
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_1");
  for (const [value, share] of [["0", 0], ["0.3", 0.3], ["1", 1], ["30", 0.15], ["-1", 0.15], ["x", 0.15]] as const) {
    vi.stubEnv("PLATFORM_FEE_PCT", value);
    expect(billingConfig()?.feeShare).toBe(share);
  }
});
