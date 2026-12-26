import { forbidden, notFound } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { moderateComments } from "@/lib/comments/service";
import { moderationSchema } from "@/lib/validations/comment";

/** Decides about several comments. Those the moderator has no right to are left alone. */
export const POST = route({ access: "session", body: moderationSchema }, async ({ user, body: { ids, action } }) => {
  const { found, changed } = await moderateComments(user, ids, action);
  if (found === 0) {
    throw notFound("These comments do not exist any more");
  }
  if (changed === 0) {
    throw forbidden();
  }
  return { count: changed };
});
