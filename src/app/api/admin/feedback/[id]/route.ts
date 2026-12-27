import { notFound } from "@/lib/api/errors";
import { authorize, route } from "@/lib/api/handler";
import { prisma } from "@/lib/prisma";
import { idParams } from "@/lib/validations/common";

export const DELETE = route({ access: "session", params: idParams }, async ({ user, params: { id } }) => {
  const feedback = await prisma.readerFeedback.findUnique({ where: { id }, select: { post: { select: { authorId: true } } } });
  if (!feedback) {
    throw notFound();
  }
  authorize(user, "comment:moderate", feedback.post);
  await prisma.readerFeedback.deleteMany({ where: { id } });
  return { success: true };
});
