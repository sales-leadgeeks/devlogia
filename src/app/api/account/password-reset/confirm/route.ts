import { resetPassword } from "@/lib/account/recovery";
import { route } from "@/lib/api/handler";
import { publicAccountLimit, resetConfirmSchema } from "@/lib/validations/account";

export const POST = route(
  { access: "public", rateLimit: publicAccountLimit("password-reset-confirm"), body: resetConfirmSchema },
  async ({ body: { token, password } }) => {
    await resetPassword(token, password);
    return { success: true };
  },
);
