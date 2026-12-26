import { route } from "@/lib/api/handler";
import { prisma } from "@/lib/prisma";
import { profileSchema } from "@/lib/validations/account";

export const PATCH = route({ access: "session", body: profileSchema }, async ({ user, body: { name } }) => {
  const account = await prisma.user.update({
    where: { id: user.id },
    data: { name: name || null },
    select: { id: true, email: true, name: true },
  });
  return { account };
});
