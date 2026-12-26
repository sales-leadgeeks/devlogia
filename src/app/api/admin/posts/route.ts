import { z } from "zod";

import { forbidden } from "@/lib/api/errors";
import { listPosts } from "@/lib/admin/posts";
import { route } from "@/lib/api/handler";
import { applyContentEffects } from "@/lib/cms/effects";
import { posts } from "@/lib/cms/posts";
import { readTransition } from "@/lib/cms/requests";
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
