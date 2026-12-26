import { z } from "zod";

import { badRequest, notFound } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { publiclyVisible } from "@/lib/cms/visibility";
import { isDatabaseEnabled, prisma } from "@/lib/prisma";
import { calculateAudioMetadata } from "@/lib/tts/cleaner";
import { idSchema, MAX_CONTENT_BODY_BYTES } from "@/lib/validations/common";

const rateLimit = { name: "narration", limit: 30, windowMs: 60_000 } as const;

const referenceSchema = z.object({ postId: idSchema.optional(), slug: z.string().max(191).optional() });
const bodySchema = referenceSchema.extend({
  title: z.string().max(300).optional(),
  contentMdx: z.string().max(500_000).optional(),
});

function findPublishedPost({ postId, slug }: z.infer<typeof referenceSchema>) {
  return prisma.post.findFirst({
    where: { ...(postId ? { id: postId } : { slug }), ...publiclyVisible() },
    select: { title: true, contentMdx: true },
  });
}

export const GET = route({ access: "public", query: referenceSchema, rateLimit }, async ({ query }) => {
  if (!query.postId && !query.slug) {
    throw badRequest("Specify postId or slug parameter");
  }
  const post = await findPublishedPost(query);
  if (!post) {
    throw notFound("Post not found");
  }
  return calculateAudioMetadata(post.title, post.contentMdx);
});

/** Narration data for a published post, or for text sent in the request (the editor preview). */
export const POST = route(
  { access: "public", body: bodySchema, maxBodyBytes: MAX_CONTENT_BODY_BYTES, rateLimit, requiresDatabase: false },
  async ({ body }) => {
    const isReference = Boolean(body.postId || body.slug) && isDatabaseEnabled;
    const { title, contentMdx } = (isReference ? await findPublishedPost(body) : null) ?? body;
    if (!title || !contentMdx) {
      throw badRequest("Missing post title or content");
    }
    return calculateAudioMetadata(title, contentMdx);
  },
);
