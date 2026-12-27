import { acceptInvite } from "@/lib/account/invites";
import { route } from "@/lib/api/handler";
import { acceptInviteSchema, publicAccountLimit } from "@/lib/validations/account";

export const POST = route(
  { access: "public", rateLimit: publicAccountLimit("invite-accept"), body: acceptInviteSchema },
  async ({ body: { token, password, name } }) => {
    const user = await acceptInvite(token, { password, name });
    return Response.json({ success: true, email: user.email }, { status: 201 });
  },
);
