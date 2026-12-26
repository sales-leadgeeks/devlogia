import { notFound } from "@/lib/api/errors";
import { authorize, route } from "@/lib/api/handler";
import { applyContentEffects } from "@/lib/cms/effects";
import { postAdapter, posts } from "@/lib/cms/posts";
import { readTransition } from "@/lib/cms/requests";
import { prisma } from "@/lib/prisma";
import { idParams, MAX_CONTENT_BODY_BYTES } from "@/lib/validations/common";
import { upsertPostSchema } from "@/lib/validations/post";

export const GET = route({ access: "session", params: idParams }, async ({ user, params: { id } }) => {
  const post = await postAdapter.find(prisma, id);
  if (!post) {
    throw notFound();
  }
  authorize(user, "post:view", post);
  return { post };
});

export const PATCH = route(
  {
    access: "session",
    apiKeyScope: "posts:write",
    params: idParams,
    body: upsertPostSchema,
    maxBodyBytes: MAX_CONTENT_BODY_BYTES,
  },
  async ({ user, params: { id }, body }) => {
    const { expectedUpdatedAt, publishedAt, revisionReason, status, action, override, feedback, ...content } = body;
    const current = await prisma.post.findUnique({ where: { id }, select: { status: true, authorId: true } });
    if (!current) {
      throw notFound();
    }
    authorize(user, "post:update", current);

    // `expectedUpdatedAt` makes sure the status read here is still the one `save` sees.
    const { row, effects } = await posts.save({
      id,
      actor: user,
      content,
      expectedUpdatedAt,
      publishedAt,
      reason: revisionReason,
      transition: readTransition(current.status, { status, action, override, feedback, publishedAt }),
    });
    applyContentEffects(effects);

    return { post: row };
  },
);

export const DELETE = route({ access: "session", params: idParams }, async ({ user, params: { id } }) => {
  const { effects } = await posts.remove({ id, actor: user });
  applyContentEffects(effects);
  return { success: true };
});
