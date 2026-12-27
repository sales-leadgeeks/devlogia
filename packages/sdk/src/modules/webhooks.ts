import type { HttpClient } from "../client";

/** Both methods need the scope `webhooks:trigger`. */
export class WebhooksModule {
  constructor(private readonly client: HttpClient) {}

  /** Lets the site build its public pages again, all of them or one post. */
  refreshPages(options: { slug?: string } = {}) {
    return this.client.request<{ revalidated: boolean }>("POST", "/api/webhooks/revalidate", { body: options });
  }

  /** Sends a webhook again that did not arrive. */
  replay(deliveryId: string) {
    return this.client.request<{ success: true }>("POST", `/api/admin/webhooks/deliveries/${encodeURIComponent(deliveryId)}/replay`);
  }
}

export type SignedWebhook = {
  /** The body exactly as it arrived, before it is parsed. */
  body: string;
  /** The header `X-Devlogia-Timestamp`. */
  timestamp: string | null;
  /** The header `X-Devlogia-Signature`. */
  signature: string | null;
};

/** Webhooks older than this are refused, so that nobody can send a captured one again. */
const MAX_AGE_SECONDS = 300;

const toHex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");

/** Whether a webhook comes from the site. `secret` is its `WEBHOOKS_SIGNING_SECRET`. */
export async function verifyWebhookSignature({ body, timestamp, signature }: SignedWebhook, secret: string, now = Date.now()): Promise<boolean> {
  if (!timestamp || !signature || !(Math.abs(now / 1000 - Number(timestamp)) <= MAX_AGE_SECONDS)) {
    return false;
  }
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = `v1=${toHex(await crypto.subtle.sign("HMAC", key, encoder.encode(`${timestamp}.${body}`)))}`;
  // Compares every character, so that the time it takes says nothing about where they differ.
  let difference = expected.length ^ signature.length;
  for (let index = 0; index < expected.length; index += 1) {
    difference |= expected.charCodeAt(index) ^ signature.charCodeAt(index);
  }
  return difference === 0;
}
