import { revalidateTag } from "next/cache";

import { confirmPassword, confirmSecondFactor } from "@/lib/account/confirm";
import { accountDeletedEmail } from "@/lib/account/emails";
import { eraseAccount } from "@/lib/account/personal-data";
import { badRequest, conflict } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { CONTENT_TAG } from "@/lib/cms/cache-tag";
import { deliverEmailsSoon, queueEmail } from "@/lib/email";
import { prisma } from "@/lib/prisma";
import { can } from "@/lib/rbac";
import { assertNotLastSuperadmin } from "@/lib/users/admin";
import { confirmationLimit, deleteAccountSchema, profileSchema } from "@/lib/validations/account";

export const PATCH = route({ access: "session", body: profileSchema }, async ({ user, body }) => {
  // An empty field removes the value. A field that was not sent stays undefined and unchanged.
  const data = Object.fromEntries(Object.entries(body).map(([field, value]) => [field, value === "" ? null : value]));
  if (body.slug) {
    const owner = await prisma.user.findUnique({ where: { slug: body.slug }, select: { id: true } });
    if (owner && owner.id !== user.id) {
      throw conflict("Somebody else uses this address. Choose another one.");
    }
  }
  const account = await prisma.user.update({
    where: { id: user.id },
    data,
    select: { id: true, email: true, name: true, slug: true, bio: true, avatarUrl: true, websiteUrl: true },
  });
  // Articles show who wrote them.
  revalidateTag(CONTENT_TAG, { expire: 0 });
  return { account };
});

/** People delete their own account. What they wrote stays without their name. */
export const DELETE = route(
  { access: "session", rateLimit: confirmationLimit, body: deleteAccountSchema },
  async ({ user, body: { password, code } }) => {
    await confirmPassword(user.id, password);
    const { mfaEnabledAt } = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { mfaEnabledAt: true } });
    if (mfaEnabledAt) {
      if (!code) {
        throw badRequest("Enter the code from your app", { issues: [{ path: "code", message: "Enter the code from your app" }] });
      }
      await confirmSecondFactor(user.id, code);
    }

    // Serializable, so that the last two owners cannot both leave at the same moment.
    await prisma.$transaction(
      async (tx) => {
        if (can(user, "settings:manage")) {
          await assertNotLastSuperadmin(tx, user.id);
        }
        await eraseAccount(tx, user.id);
        await tx.auditLog.create({ data: { userId: user.id, action: "user:delete", targetId: user.id } });
        // Somebody else might have done it. The cleanup job removes this last email as well.
        await queueEmail(tx, { kind: "account-deleted", to: user.email, message: accountDeletedEmail() });
      },
      { isolationLevel: "Serializable" },
    );
    deliverEmailsSoon();
    revalidateTag(CONTENT_TAG, { expire: 0 });
    return { success: true };
  },
);
