import { createHmac } from "node:crypto";

import { logger } from "@/lib/logger";
import { safeEqual } from "@/lib/security/constant-time";

/**
 * Outgoing webhooks. Receivers get the event payload as the JSON body and everything about the
 * delivery in headers:
 *
 *   X-Devlogia-Event        post.published
 *   X-Devlogia-Event-Id     the same for every attempt; use it to ignore duplicates
 *   X-Devlogia-Timestamp    Unix seconds, part of the signature
 *   X-Devlogia-Signature    v1=<hex HMAC-SHA256 of "<timestamp>.<body>">
 *
 * Any 2xx answer counts as received. See `outbox.ts` for retries.
 */

const TIMEOUT_MS = 10_000;

export type WebhookEvent = {
  readonly id: string;
  readonly type: string;
  readonly payload: unknown;
};

export type WebhookResult = {
  readonly ok: boolean;
  readonly status: number | null;
  readonly error: string | null;
  readonly durationMs: number;
};

/** Endpoints from `WEBHOOKS_OUTBOUND_URLS`, a JSON array. Unusable entries are logged and skipped. */
export function webhookEndpoints(): string[] {
  const raw = process.env.WEBHOOKS_OUTBOUND_URLS?.trim();
  if (!raw) {
    return [];
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = null;
  }
  if (!Array.isArray(parsed)) {
    logger.error("WEBHOOKS_OUTBOUND_URLS must be a JSON array of URLs; no webhooks are sent");
    return [];
  }

  const valid = parsed.filter(
    (url): url is string => typeof url === "string" && /^https?:\/\//.test(url) && URL.canParse(url) && url.length <= 512,
  );
  if (valid.length < parsed.length) {
    logger.error({ skipped: parsed.length - valid.length }, "WEBHOOKS_OUTBOUND_URLS contains invalid entries");
  }
  return [...new Set(valid)];
}

export function signWebhook(body: string, timestamp: string, secret: string) {
  return `v1=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;
}

/** Everything about a delivery that is not in its body. */
export function webhookHeaders({ id, type }: Pick<WebhookEvent, "id" | "type">, body: string, timestamp: string, secret: string) {
  return {
    "Content-Type": "application/json",
    "User-Agent": "Devlogia-Webhooks/1.0",
    "X-Devlogia-Event": type,
    "X-Devlogia-Event-Id": id,
    "X-Devlogia-Timestamp": timestamp,
    "X-Devlogia-Signature": signWebhook(body, timestamp, secret),
  };
}

/** What a receiver does. Used by the tests and shown in the docs. */
export function verifyWebhook(
  input: { body: string; timestamp: string; signature: string },
  secret: string,
  now = Date.now(),
) {
  const age = Math.abs(now / 1000 - Number(input.timestamp));
  return age <= 300 && safeEqual(input.signature, signWebhook(input.body, input.timestamp, secret));
}

/** Sends one event to one endpoint. Never throws: the result says what happened. */
export async function sendWebhook(url: string, event: WebhookEvent): Promise<WebhookResult> {
  const startedAt = performance.now();
  const finish = (result: Omit<WebhookResult, "durationMs">): WebhookResult => ({
    ...result,
    durationMs: Math.round(performance.now() - startedAt),
  });

  const secret = process.env.WEBHOOKS_SIGNING_SECRET;
  if (!secret) {
    return finish({ ok: false, status: null, error: "WEBHOOKS_SIGNING_SECRET is not set, so nothing can be signed" });
  }

  const body = JSON.stringify(event.payload);
  const timestamp = String(Math.floor(Date.now() / 1000));
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: webhookHeaders(event, body, timestamp, secret),
      body,
      // A redirect would forward the signed payload to an address nobody configured.
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    await response.body?.cancel();
    return finish({
      ok: response.ok,
      status: response.status,
      error: response.ok ? null : `Endpoint answered ${response.status}`,
    });
  } catch (error) {
    const isTimeout = (error as { name?: unknown } | null)?.name === "TimeoutError";
    return finish({
      ok: false,
      status: null,
      error: isTimeout ? `No answer within ${TIMEOUT_MS / 1000} seconds` : "Could not connect to the endpoint",
    });
  }
}
