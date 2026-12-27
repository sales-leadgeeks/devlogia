import type { z } from "zod";

import { notFound } from "@/lib/api/errors";
import { authorize, type SessionUser } from "@/lib/api/handler";
import { applyContentEffects } from "@/lib/cms/effects";
import { posts, type PostRow } from "@/lib/cms/posts";
import { readTransition } from "@/lib/cms/requests";
import { prisma } from "@/lib/prisma";
import type { createPostSchema, upsertPostSchema } from "@/lib/validations/post";

const STARTER_CONTENT = (title: string) =>
  `# ${title}\n\nStart writing your post. You can use **markdown** and <Callout>MDX</Callout> components.`;

/** Creates a post for the console and for the API: same workflow, same effects. */
export async function createPost(user: SessionUser, body: z.output<typeof createPostSchema>): Promise<PostRow> {
  const { publishedAt, revisionReason, status, action, override, feedback, ...content } = body;
  const { row, effects } = await posts.create({
    actor: user,
    content: { ...content, contentMdx: content.contentMdx ?? STARTER_CONTENT(content.title ?? "Untitled draft") },
    publishedAt,
    reason: revisionReason,
    transition: readTransition("DRAFT", { status, action, override, feedback, publishedAt }),
  });
  applyContentEffects(effects);
  return row;
}

/** Saves a post, when the user may change it and nobody else did in the meantime. */
export async function savePost(user: SessionUser, id: string, body: z.output<typeof upsertPostSchema>): Promise<PostRow> {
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
  return row;
}

/** What the API shows of a post. Other columns are for the console and may change at any time. */
export const toApiPost = ({ id, title, slug, summary, contentMdx, coverUrl, status, locale, tags, publishedAt, updatedAt }: PostRow) => ({
  id,
  title,
  slug,
  summary,
  contentMdx,
  coverUrl,
  status,
  locale,
  tags: tags.map(({ tag }) => tag.name),
  publishedAt,
  updatedAt,
});
