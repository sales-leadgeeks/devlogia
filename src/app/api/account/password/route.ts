import { confirmPassword } from "@/lib/account/confirm";
import { changePassword } from "@/lib/account/recovery";
import { route } from "@/lib/api/handler";
import { changePasswordSchema, confirmationLimit } from "@/lib/validations/account";

export const POST = route(
  { access: "session", rateLimit: confirmationLimit, body: changePasswordSchema },
  async ({ user, body: { currentPassword, password } }) => {
    await confirmPassword(user.id, currentPassword);
    await changePassword(user, password);
    return { success: true };
  },
);
