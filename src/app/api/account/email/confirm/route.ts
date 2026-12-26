import { confirmEmail } from "@/lib/account/recovery";
import { route } from "@/lib/api/handler";
import { emailConfirmSchema, publicAccountLimit } from "@/lib/validations/account";

export const POST = route(
  { access: "public", rateLimit: publicAccountLimit("email-confirm"), body: emailConfirmSchema },
  async ({ body: { token } }) => ({ success: true, email: await confirmEmail(token) }),
);
