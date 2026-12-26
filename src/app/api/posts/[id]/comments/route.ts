import { z } from "zod";

import { badRequest, notFound } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { publiclyVisible } from "@/lib/cms/visibility";
import { isDatabaseEnabled, prisma } from "@/lib/prisma";
import { idParams, idSchema } from "@/lib/validations/common";

const publicComment = {
  id: true,
  postId: true,
  parentId: true,
  authorName: true,
  content: true,
  createdAt: true,
} as const;

const commentSchema = z.object({
  authorName: z.string("Author name is required").trim().min(1, "Author name is required").max(80),
  authorEmail: z.email("Valid email address is required").max(191).toLowerCase(),
  content: z.string("Comment content is required").trim().min(1, "Comment content is required").max(5_000),
  parentId: idSchema.nullish(),
});

export const GET = route(
  { access: "public", params: idParams, requiresDatabase: false },
  async ({ params: { id } }) => {
    if (!isDatabaseEnabled) {
      return { comments: [] };
    }
    const comments = await prisma.comment.findMany({
      where: { postId: id, status: "APPROVED" },
      orderBy: { createdAt: "asc" },
      select: publicComment,
    });
    return { comments };
  },
);

export const POST = route(
  {
    access: "public",
    params: idParams,
    body: commentSchema,
    rateLimit: { name: "comments", limit: 5, windowMs: 60_000 },
  },
  async ({ params: { id }, body }) => {
    if (!(await prisma.post.findFirst({ where: { id, ...publiclyVisible() }, select: { id: true } }))) {
      throw notFound("Post not found");
    }
    if (body.parentId) {
      const parent = await prisma.comment.findFirst({
        where: { id: body.parentId, postId: id, status: "APPROVED" },
        select: { id: true },
      });
      if (!parent) {
        throw badRequest("The comment you are replying to does not exist");
      }
    }

    const comment = await prisma.comment.create({
      data: { ...body, parentId: body.parentId ?? null, postId: id, status: "APPROVED" },
      select: publicComment,
    });
    return Response.json({ comment }, { status: 201 });
  },
);
