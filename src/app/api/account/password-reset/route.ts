import { after } from "next/server";

import { requestPasswordReset } from "@/lib/account/recovery";
import { unavailable } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { isEmailEnabled } from "@/lib/email";
import { logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/ratelimit";
import { publicAccountLimit, resetRequestSchema } from "@/lib/validations/account";

/**
 * Sends a reset link. The answer never says whether the account exists, and the work happens after
 * it, so the response time does not say it either.
 */
export const POST = route(
  { access: "public", rateLimit: publicAccountLimit("password-reset"), body: resetRequestSchema },
  async ({ body: { email } }) => {
    if (!isEmailEnabled()) {
      throw unavailable("This site cannot send email. Ask an administrator for a reset link.");
    }
    after(async () => {
      try {
        // Also per address, so that nobody can flood somebody else's inbox from many machines.
        const { success } = await checkRateLimit(`password-reset-email:${email}`, 3, 15 * 60_000);
        if (success) {
          await requestPasswordReset(email);
        }
      } catch (error) {
        logger.error({ err: error }, "Could not create a password reset link");
      }
    });
    return { success: true };
  },
);
