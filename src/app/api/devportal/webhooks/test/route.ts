import { randomBytes } from "node:crypto";
import { performance } from "node:perf_hooks";

import { z } from "zod";

import { badRequest, conflict, HttpError, unavailable, unprocessable } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { logger } from "@/lib/logger";
import { ReplayStoreUnavailableError, registerNonce } from "@/lib/security/replay-store";
import { OutboundAddressBlockedError, sendGuardedRequest, validateOutboundUrl } from "@/lib/security/outbound-url";
import { webhookHeaders } from "@/lib/webhooks";

const requestSchema = z.object({
  url: z.url().max(2048),
  event: z.string().min(1).max(128),
  payload: z.unknown().optional(),
  headers: z.record(z.string(), z.string()).optional(),
  nonce: z.string().min(1).max(128).optional(),
});

function getSigningKey() {
  const key = process.env.WEBHOOK_SIGNING_KEY;
  if (!key) {
    throw new Error("WEBHOOK_SIGNING_KEY is not configured");
  }
  return key;
}

function generateNonce() {
  return randomBytes(12).toString("hex");
}

const targetNotAllowed = () => badRequest("Target host not allowed");

export const POST = route({ access: "webhook:test", body: requestSchema, requiresDatabase: false }, async ({ body }) => {
  const target = await validateOutboundUrl(body.url);
  if (!target.ok) {
    if (target.reason === "protocol_not_allowed" || target.reason === "invalid_url") {
      throw badRequest("Target URL not allowed");
    }
    throw targetNotAllowed();
  }

  const ttlSeconds = Number(process.env.WEBHOOK_REPLAY_TTL_SEC ?? "300");
  const ttlMs = Number.isFinite(ttlSeconds) && ttlSeconds > 0 ? ttlSeconds * 1000 : 300_000;
  const nonce = body.nonce ?? generateNonce();

  let registered: boolean;
  try {
    registered = await registerNonce(nonce, ttlMs);
  } catch (error) {
    if (error instanceof ReplayStoreUnavailableError) {
      throw unavailable("Replay protection unavailable");
    }
    throw error;
  }
  if (!registered) {
    throw conflict("Replay detected");
  }

  const timestamp = Math.floor(Date.now() / 1000).toString();
  let signingKey: string;
  try {
    signingKey = getSigningKey();
  } catch (error) {
    throw new HttpError(500, "internal_error", "Webhook signing key missing", { cause: error });
  }

  // The same as `sendWebhook` sends, except for the key: nobody can pass a test off as a real event.
  const serialized = JSON.stringify(body.payload ?? {});

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  const started = performance.now();

  try {
    const headers = new Headers(body.headers);
    for (const [name, value] of Object.entries(webhookHeaders({ id: nonce, type: body.event }, serialized, timestamp, signingKey))) {
      headers.set(name, value);
    }
    // http/https.request with a guarded `lookup` hook: the connect address is
    // re-classified (DNS rebinding) and redirects are never followed.
    const response = await sendGuardedRequest(target.url, {
      method: "POST",
      headers: Object.fromEntries(headers),
      body: serialized,
      signal: controller.signal,
    });

    clearTimeout(timeout);

    const latencyMs = performance.now() - started;
    const text = response.body;
    const excerpt = text.length > 2000 ? `${text.slice(0, 2000)}…` : text;

    return {
      result: {
        status: response.status,
        latencyMs,
        body: excerpt,
        timestamp: new Date().toISOString(),
      },
    };
  } catch (error) {
    clearTimeout(timeout);
    if (error instanceof OutboundAddressBlockedError) {
      throw targetNotAllowed();
    }
    logger.warn({ err: error }, "Failed to dispatch test webhook");
    throw unprocessable("Failed to dispatch webhook");
  }
});
