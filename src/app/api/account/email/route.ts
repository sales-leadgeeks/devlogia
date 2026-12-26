import { confirmPassword } from "@/lib/account/confirm";
import { requestEmailVerification } from "@/lib/account/recovery";
import { badRequest, unavailable } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { isEmailEnabled } from "@/lib/email";
import { prisma } from "@/lib/prisma";
import { changeEmailSchema, confirmationLimit } from "@/lib/validations/account";

/** Starts a change of address. It takes effect when the link sent to the new address is opened. */
export const POST = route(
  { access: "session", rateLimit: confirmationLimit, body: changeEmailSchema },
  async ({ user, body: { email, password } }) => {
    if (!isEmailEnabled()) {
      throw unavailable("This site cannot send email, so an address cannot be confirmed. Ask an administrator.");
    }
    await confirmPassword(user.id, password);
    const account = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { email: true, emailVerifiedAt: true },
    });
    if (email === account.email && account.emailVerifiedAt) {
      throw badRequest("This is already your address");
    }
    if (email !== account.email && (await prisma.user.findUnique({ where: { email }, select: { id: true } }))) {
      throw badRequest("This address cannot be used");
    }
    await requestEmailVerification(user.id, email);
    return { success: true };
  },
);
