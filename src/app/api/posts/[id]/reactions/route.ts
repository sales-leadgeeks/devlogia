import { z } from "zod";

import { notFound } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { publiclyVisible } from "@/lib/cms/visibility";
import { isDatabaseEnabled, prisma } from "@/lib/prisma";
import { idParams } from "@/lib/validations/common";

const REACTIONS = ["clap", "heart", "fire", "rocket", "thinking"] as const;

const reactionSchema = z.object({
  type: z.enum(REACTIONS).default("clap"),
  /** Claps are sent in batches of quick clicks. */
  amount: z.number().int().min(1).max(10).default(1),
});

async function countReactions(postId: string) {
  const rows = isDatabaseEnabled
    ? await prisma.postReaction.findMany({ where: { postId }, select: { type: true, count: true } })
    : [];
  return Object.fromEntries(REACTIONS.map((type) => [type, rows.find((row) => row.type === type)?.count ?? 0]));
}

export const GET = route(
  { access: "public", params: idParams, requiresDatabase: false },
  async ({ params: { id } }) => ({ reactions: await countReactions(id) }),
);

export const POST = route(
  {
    access: "public",
    params: idParams,
    body: reactionSchema,
    rateLimit: { name: "reactions", limit: 30, windowMs: 60_000 },
  },
  async ({ params: { id }, body: { type, amount } }) => {
    if (!(await prisma.post.findFirst({ where: { id, ...publiclyVisible() }, select: { id: true } }))) {
      throw notFound("Post not found");
    }

    await prisma.postReaction.upsert({
      where: { postId_type: { postId: id, type } },
      update: { count: { increment: amount } },
      create: { postId: id, type, count: amount },
    });
    return { reactions: await countReactions(id) };
  },
);
