import { notFound } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { applyContentEffects } from "@/lib/cms/effects";
import { withDerivedPublished } from "@/lib/cms/page-status";
import { pages } from "@/lib/cms/pages";
import { readTransition } from "@/lib/cms/requests";
import { prisma } from "@/lib/prisma";
import { idParams, MAX_CONTENT_BODY_BYTES } from "@/lib/validations/common";
import { updatePageSchema } from "@/lib/validations/page";

export const PATCH = route(
  { access: "page:update", params: idParams, body: updatePageSchema, maxBodyBytes: MAX_CONTENT_BODY_BYTES },
  async ({ user, params: { id }, body: { title, slug, contentMdx, expectedUpdatedAt, ...request } }) => {
    const current = await prisma.page.findUnique({ where: { id }, select: { status: true } });
    if (!current) {
      throw notFound();
    }

    const { row, effects } = await pages.save({
      id,
      actor: user,
      content: { title, slug, contentMdx },
      expectedUpdatedAt,
      publishedAt: request.publishedAt,
      transition: readTransition(current.status, request),
    });
    applyContentEffects(effects);

    return { page: withDerivedPublished(row) };
  },
);

export const DELETE = route({ access: "page:delete", params: idParams }, async ({ user, params: { id } }) => {
  const { effects } = await pages.remove({ id, actor: user });
  applyContentEffects(effects);
  return { success: true };
});
