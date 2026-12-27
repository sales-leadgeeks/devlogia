import { createInvite, listInvites } from "@/lib/account/invites";
import { route } from "@/lib/api/handler";
import { isEmailEnabled } from "@/lib/email";
import { assertCanAssign } from "@/lib/users/admin";
import { inviteSchema } from "@/lib/validations/account";

export const GET = route({ access: "user:list" }, async () => ({ invites: await listInvites() }));

/** Invites somebody, or sends a new link to somebody who was invited before. */
export const POST = route({ access: "user:invite", body: inviteSchema }, async ({ user, body: { email, role } }) => {
  assertCanAssign(user, role);
  const { id, url, expiresAt } = await createInvite(user, email, role);
  // The inviter gets the link as well, for sites without email and for mail that got lost.
  return Response.json({ invite: { id, email, role, expiresAt }, url, emailSent: isEmailEnabled() }, { status: 201 });
});
