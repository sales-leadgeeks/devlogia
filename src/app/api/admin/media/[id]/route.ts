import { z } from "zod";

import { notFound } from "@/lib/api/errors";
import { authorize, route } from "@/lib/api/handler";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { removeObject } from "@/lib/storage";
import { idParams } from "@/lib/validations/common";

const updateSchema = z.object({ alt: z.string().trim().max(256).nullable() });

async function loadMedia(id: string) {
  const media = await prisma.media.findUnique({ where: { id } });
  if (!media) {
    throw notFound();
  }
  return media;
}

export const PATCH = route(
  { access: "session", params: idParams, body: updateSchema },
  async ({ user, params: { id }, body }) => {
    const existing = await loadMedia(id);
    authorize(user, "media:update", { authorId: existing.ownerId });

    const media = await prisma.media.update({ where: { id }, data: { alt: body.alt } });
    await recordAuditLog({ userId: user.id, action: "media:update", targetId: id, meta: { alt: media.alt } });

    return { media };
  },
);

export const DELETE = route({ access: "session", params: idParams }, async ({ user, params: { id } }) => {
  const media = await loadMedia(id);
  authorize(user, "media:delete", { authorId: media.ownerId });

  await removeObject(media.path);
  await prisma.media.delete({ where: { id } });
  await recordAuditLog({ userId: user.id, action: "media:delete", targetId: id, meta: { path: media.path } });

  return { success: true };
});
