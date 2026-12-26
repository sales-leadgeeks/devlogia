import crypto from "node:crypto";

/**
 * Compares a presented secret with the configured one without leaking, through timing, how many
 * characters match or how long the secret is. False when either side is missing, so an unset
 * secret never matches.
 */
export function safeEqual(presented: string | null | undefined, expected: string | null | undefined) {
  if (!presented || !expected) {
    return false;
  }
  const digest = (value: string) => crypto.createHash("sha256").update(value).digest();
  return crypto.timingSafeEqual(digest(presented), digest(expected));
}
