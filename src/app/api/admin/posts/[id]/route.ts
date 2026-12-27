import { notFound } from "@/lib/api/errors";
import { authorize, route } from "@/lib/api/handler";
import { applyContentEffects } from "@/lib/cms/effects";
import { postAdapter, posts } from "@/lib/cms/posts";
import { savePost } from "@/lib/cms/write";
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
  { access: "session", params: idParams, body: upsertPostSchema, maxBodyBytes: MAX_CONTENT_BODY_BYTES },
  async ({ user, params: { id }, body }) => ({ post: await savePost(user, id, body) }),
);

export const DELETE = route({ access: "session", params: idParams }, async ({ user, params: { id } }) => {
  const { effects } = await posts.remove({ id, actor: user });
  applyContentEffects(effects);
  return { success: true };
});
