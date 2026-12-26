import { cacheableJson } from "@/lib/api/conditional";
import { notFound } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { postAdapter } from "@/lib/cms/posts";
import { isPubliclyVisible } from "@/lib/cms/visibility";
import { prisma } from "@/lib/prisma";
import { can } from "@/lib/rbac";
import { idParams } from "@/lib/validations/common";

/** Saving works like in the console: same validation, permissions, workflow and conflict check. */
export { PATCH } from "@/app/api/admin/posts/[id]/route";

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
      {
        post: {
          id: post.id,
          title: post.title,
          slug: post.slug,
          summary: post.summary,
          contentMdx: post.contentMdx,
          coverUrl: post.coverUrl,
          status: post.status,
          tags: post.tags.map(({ tag }) => tag.name),
          publishedAt: post.publishedAt,
          updatedAt: post.updatedAt,
        },
      },
      { cacheControl: "private, no-store" },
    );
  },
);
