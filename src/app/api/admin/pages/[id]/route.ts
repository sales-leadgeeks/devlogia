import { notFound } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { recordAuditLog } from "@/lib/audit";
import { pageTransition, resolvePageStatusWrite, withDerivedPublished } from "@/lib/cms/page-status";
import { createPageRevisionSnapshot } from "@/lib/cms/revisions";
import { ensureUniqueSlug } from "@/lib/cms/slugs";
import { prisma } from "@/lib/prisma";
import { slugify } from "@/lib/utils";
import { idParams, MAX_CONTENT_BODY_BYTES } from "@/lib/validations/common";
import { pageSchema } from "@/lib/validations/page";

export const PATCH = route(
  { access: "page:update", params: idParams, body: pageSchema, maxBodyBytes: MAX_CONTENT_BODY_BYTES },
  async ({ user, params: { id }, body }) => {
    const existing = await prisma.page.findUnique({ where: { id } });
    if (!existing) {
      throw notFound();
    }

    const page = await prisma.page.update({
      where: { id },
      data: {
        title: body.title,
        slug: await ensureUniqueSlug(prisma.page, slugify(body.slug), id),
        contentMdx: body.contentMdx,
        ...resolvePageStatusWrite(body.published, existing),
      },
    });
    const transition = pageTransition(existing.status, page.status);

    await createPageRevisionSnapshot({
      prisma,
      page: existing,
      userId: user.id,
      reason: transition === "page:publish" ? "publish" : "manual",
    });
    await recordAuditLog({
      userId: user.id,
      action: "page:update",
      targetId: page.id,
      meta: { status: page.status, published: page.status === "PUBLISHED" },
    });
    if (transition !== "page:update") {
      await recordAuditLog({ userId: user.id, action: transition, targetId: page.id, meta: { slug: page.slug } });
    }

    return { page: withDerivedPublished(page) };
  },
);

export const DELETE = route({ access: "page:delete", params: idParams }, async ({ user, params: { id } }) => {
  const page = await prisma.page.findUnique({ where: { id } });
  if (!page) {
    throw notFound();
  }

  await prisma.$transaction([
    prisma.pageRevision.deleteMany({ where: { pageId: id } }),
    prisma.page.delete({ where: { id } }),
  ]);
  await recordAuditLog({ userId: user.id, action: "page:delete", targetId: id, meta: { slug: page.slug } });

  return { success: true };
});
