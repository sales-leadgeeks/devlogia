import { z } from "zod";

import { badRequest, unauthorized, unavailable } from "@/lib/api/errors";
import { invalidInput, readBodyBytes, route } from "@/lib/api/handler";
import { queryFederationRecommendations } from "@/lib/federation/query";
import { verifyFederationSignature } from "@/lib/security/federation-signature";
import { tenantConfig } from "@/lib/tenant";

const bodySchema = z.object({
  query: z.string().max(300).optional(),
  limit: z.number().int().min(1).max(50).optional(),
  tags: z.array(z.string().max(100)).max(20).optional(),
});

/** Needs a signed request from a peer as well as a caller who may read federation data. */
export const POST = route(
  {
    access: "federation:view",
    apiKeyScope: "federation:sync",
    rateLimit: { name: "federation", limit: 60, windowMs: 60_000 },
  },
  async ({ request }) => {
    const timestamp = request.headers.get("x-devlogia-timestamp");
    const signature = request.headers.get("x-devlogia-signature");
    if (!timestamp || !signature) {
      throw unauthorized("Missing federation signature");
    }

    const raw = new TextDecoder().decode(await readBodyBytes(request, 64 * 1024));
    const path = new URL(request.url).pathname;
    if (!verifyFederationSignature({ method: request.method, path, timestamp, signature, body: raw })) {
      throw unauthorized("Invalid or expired federation signature");
    }
    if (!tenantConfig.federation.indexUrl) {
      throw unavailable("Federation index unavailable");
    }

    let json: unknown;
    try {
      json = raw ? JSON.parse(raw) : {};
    } catch {
      throw badRequest("Request body must be valid JSON");
    }
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) {
      throw invalidInput(parsed.error);
    }

    const result = await queryFederationRecommendations({
      ...parsed.data,
      tenantSlug: process.env.TENANT_SLUG ?? "default",
    });
    return Response.json(result, {
      headers: {
        "X-Federation-Latency": result.latencyMs.toFixed(0),
        "X-Federation-Fallback": result.fallback ? "1" : "0",
      },
    });
  },
);
