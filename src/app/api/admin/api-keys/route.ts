import { z } from "zod";

import { forbidden, unavailable } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { recordAuditLog } from "@/lib/audit";
import {
  API_KEY_SCOPES,
  DEFAULT_KEY_LIFETIME_DAYS,
  grantableScopes,
  MAX_KEY_LIFETIME_DAYS,
} from "@/lib/security/api-key-scopes";
import { getAllApiKeys, issueApiKey, ManagedKeysUnavailableError } from "@/lib/security/api-keys";

const issueKeySchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  scopes: z
    .array(z.enum(API_KEY_SCOPES))
    .min(1, "At least one scope is required")
    .transform((scopes) => [...new Set(scopes)]),
  /** Null means the key never expires, which only the owner may choose. */
  expiresDays: z.number().int().min(1).max(MAX_KEY_LIFETIME_DAYS).nullable().default(DEFAULT_KEY_LIFETIME_DAYS),
});

export const GET = route({ access: "api_key:view", requiresDatabase: false }, async () => {
  const keys = await getAllApiKeys();
  // Environment keys carry their plaintext on the server; never send it.
  return { keys: keys.map((record) => ({ ...record, key: record.displayKey })) };
});

export const POST = route(
  { access: "api_key:manage", body: issueKeySchema, requiresDatabase: false },
  async ({ user, body }) => {
    const grantable = grantableScopes(user);
    const denied = body.scopes.filter((scope) => !grantable.includes(scope));
    if (denied.length > 0) {
      throw forbidden(`Your role cannot grant: ${denied.join(", ")}`);
    }
    if (body.expiresDays === null && !grantable.includes("admin:full")) {
      throw forbidden("Your role can only issue keys that expire");
    }

    let issued: Awaited<ReturnType<typeof issueApiKey>>;
    try {
      issued = await issueApiKey({ ...body, createdById: user.id });
    } catch (error) {
      throw error instanceof ManagedKeysUnavailableError ? unavailable(error.message) : error;
    }

    await recordAuditLog({
      userId: user.id,
      action: "api_key:issue",
      targetId: issued.record.id,
      meta: { name: issued.record.name, scopes: issued.record.scopes, expiresAt: issued.record.expiresAt },
    });

    return Response.json(
      {
        message: "Scoped API key issued successfully",
        record: issued.record,
        secretKey: issued.secretKey, // Returned once, never stored in plaintext.
      },
      { status: 201 },
    );
  },
);
