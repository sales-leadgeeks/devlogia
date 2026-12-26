import { badRequest, forbidden, notFound, unavailable } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { recordAuditLog } from "@/lib/audit";
import { grantableScopes } from "@/lib/security/api-key-scopes";
import { ManagedKeysUnavailableError, rotateApiKey } from "@/lib/security/api-keys";
import { idParams } from "@/lib/validations/common";

export const POST = route(
  { access: "api_key:manage", params: idParams, requiresDatabase: false },
  async ({ user, params: { id } }) => {
    if (id.startsWith("env_")) {
      throw badRequest("Environment API keys cannot be rotated here. Change them in the environment instead.");
    }

    // The new secret acts for whoever rotates it, so they must be able to grant every scope.
    const grantable = grantableScopes(user);
    let rotated: Awaited<ReturnType<typeof rotateApiKey>>;
    try {
      rotated = await rotateApiKey(id, {
        createdById: user.id,
        authorize(scopes) {
          if (scopes.some((scope) => !grantable.includes(scope))) {
            throw forbidden("Your role cannot grant every scope this key has");
          }
        },
      });
    } catch (error) {
      throw error instanceof ManagedKeysUnavailableError ? unavailable(error.message) : error;
    }
    if (!rotated) {
      throw notFound("API key not found, or no longer active");
    }

    await recordAuditLog({
      userId: user.id,
      action: "api_key:rotate",
      targetId: id,
      meta: { successorId: rotated.record.id, previousExpiresAt: rotated.previous.expiresAt },
    });

    return Response.json(
      { record: rotated.record, previous: rotated.previous, secretKey: rotated.secretKey },
      { status: 201 },
    );
  },
);
