import { z } from "zod";

import { listPages } from "@/lib/admin/pages";
import { route } from "@/lib/api/handler";
import { applyContentEffects } from "@/lib/cms/effects";
import { withDerivedPublished } from "@/lib/cms/page-status";
import { pages } from "@/lib/cms/pages";
import { readTransition } from "@/lib/cms/requests";
import { MAX_CONTENT_BODY_BYTES, pageQuery } from "@/lib/validations/common";
import { createPageSchema } from "@/lib/validations/page";

const querySchema = z.object({ q: z.string().trim().max(200).optional(), ...pageQuery });

/** Without the texts: read a single page for that. */
export const GET = route({ access: "page:view", query: querySchema }, async ({ query: { q, ...page } }) => {
  const { pages: rows, nextCursor } = await listPages({ search: q, ...page });
  return { pages: rows.map(withDerivedPublished), nextCursor };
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
