import { route } from "@/lib/api/handler";
import { applyContentEffects } from "@/lib/cms/effects";
import { withDerivedPublished } from "@/lib/cms/page-status";
import { pages } from "@/lib/cms/pages";
import { readTransition } from "@/lib/cms/requests";
import { prisma } from "@/lib/prisma";
import { MAX_CONTENT_BODY_BYTES } from "@/lib/validations/common";
import { createPageSchema } from "@/lib/validations/page";

export const GET = route({ access: "page:view" }, async () => {
  const rows = await prisma.page.findMany({ orderBy: { updatedAt: "desc" } });
  return { pages: rows.map(withDerivedPublished) };
});

const STARTER_CONTENT = (title: string) =>
  `# ${title}\n\nWelcome to your new page. Update this content in the admin dashboard.`;

export const POST = route(
  { access: "page:create", body: createPageSchema, maxBodyBytes: MAX_CONTENT_BODY_BYTES },
  async ({ user, body: { title, slug, contentMdx, ...request } }) => {
    const { row, effects } = await pages.create({
      actor: user,
      content: { title, slug, contentMdx: contentMdx ?? STARTER_CONTENT(title ?? "Untitled page") },
      publishedAt: request.publishedAt,
      transition: readTransition("DRAFT", request),
    });
    applyContentEffects(effects);

    return Response.json({ page: withDerivedPublished(row) }, { status: 201 });
  },
);
