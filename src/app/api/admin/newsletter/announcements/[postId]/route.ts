import { z } from "zod";

import { route } from "@/lib/api/handler";
import { announce, cancelAnnouncement } from "@/lib/newsletter/announce";
import { idSchema } from "@/lib/validations/common";

const params = z.object({ postId: idSchema });

export const POST = route({ access: "newsletter:manage", params }, async ({ user, params: { postId } }) => {
  await announce(user, postId);
  return { success: true };
});

export const DELETE = route({ access: "newsletter:manage", params }, async ({ user, params: { postId } }) => {
  await cancelAnnouncement(user, postId);
  return { success: true };
});
