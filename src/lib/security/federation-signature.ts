import { createVerify } from "node:crypto";

import { logger } from "@/lib/logger";
import { recordSignatureVerification } from "@/lib/metrics/advanced";

export type SignatureInput = {
  method: string;
  path: string;
  body: string;
  timestamp: string;
  signature: string;
};

function getPublicKey() {
  const key = process.env.FEDERATION_SIGNING_PUBLIC_KEY;
  if (!key) {
    throw new Error("FEDERATION_SIGNING_PUBLIC_KEY is not configured");
  }
  return key;
}

export function buildSignaturePayload(input: SignatureInput) {
  return [input.method.toUpperCase(), input.path, input.timestamp, input.body].join("\n");
}

/** How far a signed request's clock may differ from ours. Older captures cannot be replayed. */
const MAX_CLOCK_SKEW_MS = 5 * 60_000;

/** Accepts Unix seconds, Unix milliseconds and ISO 8601. */
function parseTimestamp(value: string) {
  if (/^\d+$/.test(value)) {
    const numeric = Number(value);
    return numeric < 1e12 ? numeric * 1000 : numeric;
  }
  return Date.parse(value);
}

export function verifyFederationSignature(input: SignatureInput, now = Date.now()) {
  // NaN for unreadable timestamps, which fails the comparison.
  if (!(Math.abs(now - parseTimestamp(input.timestamp)) <= MAX_CLOCK_SKEW_MS)) {
    recordSignatureVerification({ success: false });
    return false;
  }

  try {
    const verifier = createVerify("RSA-SHA256");
    verifier.update(buildSignaturePayload(input));
    verifier.end();
    const isValid = verifier.verify(getPublicKey(), Buffer.from(input.signature, "base64"));
    recordSignatureVerification({ success: isValid });
    return isValid;
  } catch (error) {
    logger.error({ err: error }, "Federation signature verification failed");
    recordSignatureVerification({ success: false });
    return false;
  }
}
