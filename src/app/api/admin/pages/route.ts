import { route } from "@/lib/api/handler";
import { recordAuditLog } from "@/lib/audit";
import { pageTransition, resolvePageStatusWrite, withDerivedPublished } from "@/lib/cms/page-status";
import { createPageRevisionSnapshot } from "@/lib/cms/revisions";
import { ensureUniqueSlug } from "@/lib/cms/slugs";
import { prisma } from "@/lib/prisma";
import { slugify } from "@/lib/utils";
import { MAX_CONTENT_BODY_BYTES } from "@/lib/validations/common";
import { pageSchema } from "@/lib/validations/page";

export const GET = route({ access: "page:view" }, async () => {
  const pages = await prisma.page.findMany({ orderBy: { updatedAt: "desc" } });
  return { pages: pages.map(withDerivedPublished) };
});

export const POST = route(
  { access: "page:create", body: pageSchema.partial(), maxBodyBytes: MAX_CONTENT_BODY_BYTES },
  async ({ user, body }) => {
    const title = body.title ?? "Untitled page";
    const slug = await ensureUniqueSlug(
      prisma.page,
      body.slug ? slugify(body.slug) : slugify(title) || `page-${Date.now()}`,
    );
    const statusFields = resolvePageStatusWrite(body.published ?? false);

    const page = await prisma.page.create({
      data: {
        title,
        slug,
        contentMdx:
          body.contentMdx ?? `# ${title}\n\nWelcome to your new page. Update this content in the admin dashboard.`,
        ...statusFields,
      },
    });
    const transition = pageTransition(null, page.status);

    await recordAuditLog({
      userId: user.id,
      action: "page:create",
      targetId: page.id,
      meta: { status: page.status, published: page.status === "PUBLISHED" },
    });
    await createPageRevisionSnapshot({
      prisma,
      page,
      userId: user.id,
      reason: transition === "page:publish" ? "publish" : "manual",
    });
    if (transition === "page:publish") {
      await recordAuditLog({ userId: user.id, action: transition, targetId: page.id, meta: { slug: page.slug } });
    }

    return Response.json({ page: withDerivedPublished(page) }, { status: 201 });
  },
);
