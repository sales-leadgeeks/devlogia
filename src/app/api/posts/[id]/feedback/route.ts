import { z } from "zod";

import { LOCALES } from "@/i18n/config";
import { notFound } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { publiclyVisible } from "@/lib/cms/visibility";
import { prisma } from "@/lib/prisma";
import { idParams } from "@/lib/validations/common";

const bodySchema = z.object({
  message: z.string().trim().min(10).max(500),
  locale: z.enum(LOCALES).default("en"),
});

/** A note to the author. It is not published and has no name on it. */
export const POST = route(
  { access: "public", params: idParams, body: bodySchema, rateLimit: { name: "feedback", limit: 5, windowMs: 10 * 60_000 } },
  async ({ params: { id }, body }) => {
    if (!(await prisma.post.findFirst({ where: { id, ...publiclyVisible() }, select: { id: true } }))) {
      throw notFound("Post not found");
    }
    await prisma.readerFeedback.create({ data: { postId: id, ...body } });
    return Response.json({ ok: true }, { status: 201 });
  },
);
