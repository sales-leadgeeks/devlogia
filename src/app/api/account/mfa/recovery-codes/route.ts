import { z } from "zod";

import { confirmPassword, confirmSecondFactor } from "@/lib/account/confirm";
import { renewRecoveryCodes } from "@/lib/account/mfa";
import { route } from "@/lib/api/handler";
import { recordAuditLog } from "@/lib/audit";
import { codeSchema, confirmationLimit, currentPasswordSchema } from "@/lib/validations/account";

/** Replaces all recovery codes. The old ones stop working. */
export const POST = route(
  {
    access: "session",
    rateLimit: confirmationLimit,
    body: z.object({ password: currentPasswordSchema, code: codeSchema }),
  },
  async ({ user, body: { password, code } }) => {
    await confirmPassword(user.id, password);
    await confirmSecondFactor(user.id, code);
    const recoveryCodes = await renewRecoveryCodes(user.id);
    await recordAuditLog({ userId: user.id, action: "auth:recovery_codes", targetId: user.id });
    return { recoveryCodes };
  },
);
