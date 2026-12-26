import type { Prisma } from "@prisma/client";
import { z } from "zod";

import { forbidden } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { applyContentEffects } from "@/lib/cms/effects";
import { posts } from "@/lib/cms/posts";
import { readTransition } from "@/lib/cms/requests";
import { prisma } from "@/lib/prisma";
import { grantScope } from "@/lib/rbac";
import { MAX_CONTENT_BODY_BYTES } from "@/lib/validations/common";
import { createPostSchema, postStatusValues } from "@/lib/validations/post";

const querySchema = z.object({ status: z.enum(postStatusValues).optional().catch(undefined) });

export const GET = route({ access: "session", query: querySchema }, async ({ user, query }) => {
  const scope = grantScope(user, "post:view");
  if (scope === "none") {
    throw forbidden();
  }

  const where: Prisma.PostWhereInput = {
    status: query.status,
    ...(scope === "own" ? { authorId: user.id } : {}),
  };
  return {
    posts: await prisma.post.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      include: { tags: { include: { tag: true } } },
    }),
  };
});

const STARTER_CONTENT = (title: string) =>
  `# ${title}\n\nStart writing your post. You can use **markdown** and <Callout>MDX</Callout> components.`;

export const POST = route(
  { access: "post:create", apiKeyScope: "posts:write", body: createPostSchema, maxBodyBytes: MAX_CONTENT_BODY_BYTES },
  async ({ user, body: { publishedAt, revisionReason, status, action, override, feedback, ...content } }) => {
    const { row, effects } = await posts.create({
      actor: user,
      content: { ...content, contentMdx: content.contentMdx ?? STARTER_CONTENT(content.title ?? "Untitled draft") },
      publishedAt,
      reason: revisionReason,
      transition: readTransition("DRAFT", { status, action, override, feedback, publishedAt }),
    });
    applyContentEffects(effects);

    return Response.json({ post: row }, { status: 201 });
  },
);
