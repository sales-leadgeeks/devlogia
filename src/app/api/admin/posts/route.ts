import { z } from "zod";

import { forbidden } from "@/lib/api/errors";
import { listPosts } from "@/lib/admin/posts";
import { route } from "@/lib/api/handler";
import { createPost } from "@/lib/cms/write";
import { grantScope } from "@/lib/rbac";
import { MAX_CONTENT_BODY_BYTES, pageQuery } from "@/lib/validations/common";
import { createPostSchema, postStatusValues } from "@/lib/validations/post";

const querySchema = z.object({
  status: z.enum(postStatusValues).optional().catch(undefined),
  /** Part of the title or address. */
  q: z.string().trim().max(200).optional(),
  ...pageQuery,
});

/** Without the texts: read a single post for that. */
export const GET = route({ access: "session", query: querySchema }, async ({ user, query: { q, ...query } }) => {
  const scope = grantScope(user, "post:view");
  if (scope === "none") {
    throw forbidden();
  }
  return listPosts({ ...query, search: q, authorId: scope === "own" ? user.id : undefined });
});

export const POST = route({ access: "post:create", body: createPostSchema, maxBodyBytes: MAX_CONTENT_BODY_BYTES }, async ({ user, body }) =>
  Response.json({ post: await createPost(user, body) }, { status: 201 }),
);
