import { notFound } from "@/lib/api/errors";
import { authorize, route } from "@/lib/api/handler";
import { createDraftPreviewToken } from "@/lib/cms/preview-token";
import { prisma } from "@/lib/prisma";
import { idParams } from "@/lib/validations/common";

export const POST = route({ access: "session", params: idParams }, async ({ user, params: { id } }) => {
  const post = await prisma.post.findUnique({ where: { id }, select: { id: true, authorId: true } });
  if (!post) {
    throw notFound();
  }
  authorize(user, "post:update", post);

  const preview = createDraftPreviewToken(post.id);
  return {
    previewUrl: `/preview/posts/${post.id}?token=${encodeURIComponent(preview.token)}`,
    expiresAt: preview.expiresAt,
  };
});
