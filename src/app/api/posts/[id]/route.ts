import { cacheableJson } from "@/lib/api/conditional";
import { notFound } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { postAdapter } from "@/lib/cms/posts";
import { isPubliclyVisible } from "@/lib/cms/visibility";
import { savePost, toApiPost } from "@/lib/cms/write";
import { prisma } from "@/lib/prisma";
import { can } from "@/lib/rbac";
import { idParams, MAX_CONTENT_BODY_BYTES } from "@/lib/validations/common";
import { upsertPostSchema } from "@/lib/validations/post";

/** One post with its content. Drafts only for the people, and the keys of the people, who may see them. */
export const GET = route(
  { access: "optional", apiKeyScope: "posts:read", params: idParams },
  async ({ request, user, params: { id } }) => {
    const post = await postAdapter.find(prisma, id);
    if (!post || !(isPubliclyVisible(post) || can(user, "post:view", post))) {
      throw notFound("Post not found");
    }

    return cacheableJson(
      request,
      { post: toApiPost(post) },
      { cacheControl: "private, no-store" },
    );
  },
);

/** Saving works like in the console: same validation, permissions, workflow and conflict check. */
export const PATCH = route(
  { access: "session", apiKeyScope: "posts:write", params: idParams, body: upsertPostSchema, maxBodyBytes: MAX_CONTENT_BODY_BYTES },
  async ({ user, params: { id }, body }) => ({ post: toApiPost(await savePost(user, id, body)) }),
);
