import { logAIExtensionUsage, usageLogSchema } from "@/lib/ai/extensions";
import { route } from "@/lib/api/handler";

export const POST = route(
  { access: "ai:use", apiKeyScope: "ai:use", body: usageLogSchema.omit({ userId: true }) },
  async ({ user, body }) => {
    // Usage is always charged to the caller; a client cannot log it for somebody else.
    const result = await logAIExtensionUsage({ ...body, userId: user.id });
    return { logId: result.logId, quota: result.quota.status, warnings: result.quota.triggered };
  },
);
