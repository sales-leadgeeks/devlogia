import { z } from "zod";

import { forbidden, notFound } from "@/lib/api/errors";
import { route, type SessionUser } from "@/lib/api/handler";
import { moderateComments, type ModerationAction } from "@/lib/comments/service";
import { prisma } from "@/lib/prisma";
import { commentStatusSchema } from "@/lib/validations/comment";
import { idParams } from "@/lib/validations/common";

const ACTIONS = { APPROVED: "approve", PENDING: "pending", SPAM: "spam" } as const;

async function moderateOne(user: SessionUser, id: string, action: ModerationAction) {
  const { found, changed } = await moderateComments(user, [id], action);
  if (found === 0) {
    throw notFound("Comment not found");
  }
  if (changed === 0) {
    throw forbidden();
  }
}

export const PATCH = route(
  { access: "session", params: idParams, body: z.object({ status: commentStatusSchema }) },
  async ({ user, params: { id }, body: { status } }) => {
    await moderateOne(user, id, ACTIONS[status]);
    return { comment: await prisma.comment.findUniqueOrThrow({ where: { id } }) };
  },
);

export const DELETE = route({ access: "comment:delete", params: idParams }, async ({ user, params: { id } }) => {
  await moderateOne(user, id, "delete");
  return { success: true };
});
