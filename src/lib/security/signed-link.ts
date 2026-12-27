import { createHmac } from "node:crypto";

import { requireAuthSecret } from "@/lib/security/auth-secret";
import { safeEqual } from "@/lib/security/constant-time";

/**
 * Values that travel through links in emails, such as "stop writing to this address". The signature
 * proves that the site made the link. It does not hide the value and does not expire, so use it only
 * where following an old link is harmless. Links that open an account use `AccountToken`.
 */
type LinkPurpose = "comment-replies" | "newsletter" | "newsletter-confirm";

function sign(purpose: LinkPurpose, value: string) {
  return createHmac("sha256", requireAuthSecret()).update(`link:${purpose}:${value}`).digest("base64url");
}

export function signValue(purpose: LinkPurpose, value: string) {
  return `${Buffer.from(value).toString("base64url")}.${sign(purpose, value)}`;
}

/** The value, or null when somebody made the token up or took it from another kind of link. */
export function readSignedValue(purpose: LinkPurpose, token: string) {
  const [encoded, signature] = token.split(".");
  const value = Buffer.from(encoded ?? "", "base64url").toString("utf8");
  return value && safeEqual(signature, sign(purpose, value)) ? value : null;
}
