import { badRequest, notFound, unavailable } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { recordAuditLog } from "@/lib/audit";
import { ManagedKeysUnavailableError, revokeApiKey } from "@/lib/security/api-keys";
import { idParams } from "@/lib/validations/common";

export const DELETE = route(
  { access: "api_key:manage", params: idParams, requiresDatabase: false },
  async ({ user, params: { id } }) => {
    if (id.startsWith("env_")) {
      throw badRequest("Environment API keys cannot be revoked here. Remove them from the environment instead.");
    }

    let revoked: boolean;
    try {
      revoked = await revokeApiKey(id);
    } catch (error) {
      throw error instanceof ManagedKeysUnavailableError ? unavailable(error.message) : error;
    }
    if (!revoked) {
      throw notFound("API key not found");
    }

    await recordAuditLog({ userId: user.id, action: "api_key:revoke", targetId: id });
    return { message: "API key revoked successfully" };
  },
);
