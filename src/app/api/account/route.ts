import { revalidateTag } from "next/cache";

import { conflict } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { CONTENT_TAG } from "@/lib/cms/cache-tag";
import { prisma } from "@/lib/prisma";
import { profileSchema } from "@/lib/validations/account";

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
