import crypto from "node:crypto";

/**
 * Compares a presented secret with the configured one without leaking, through timing, how many
 * characters match. Its length is no secret: it is in the documentation. False when either side is
 * missing, so an unset secret never matches.
 */
export function safeEqual(presented: string | null | undefined, expected: string | null | undefined) {
  if (!presented || !expected) {
    return false;
  }
  const [left, right] = [Buffer.from(presented), Buffer.from(expected)];
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}
