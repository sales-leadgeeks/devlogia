import { notFound } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { createDraftPreviewToken } from "@/lib/cms/preview-token";
import { prisma } from "@/lib/prisma";
import { idParams } from "@/lib/validations/common";

export const POST = route({ access: "page:update", params: idParams }, async ({ params: { id } }) => {
  const page = await prisma.page.findUnique({ where: { id }, select: { id: true } });
  if (!page) {
    throw notFound();
  }

  const preview = createDraftPreviewToken(page.id);
  return {
    previewUrl: `/preview/pages/${page.id}?token=${encodeURIComponent(preview.token)}`,
    expiresAt: preview.expiresAt,
  };
});
