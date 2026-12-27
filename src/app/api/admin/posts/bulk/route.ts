import { HttpError } from "@/lib/api/errors";
import { route, type SessionUser } from "@/lib/api/handler";
import { applyContentEffects } from "@/lib/cms/effects";
import type { ContentChange, ContentEffects } from "@/lib/cms/engine";
import { posts, type PostRow } from "@/lib/cms/posts";
import { logger } from "@/lib/logger";
import { bulkPostSchema } from "@/lib/validations/post";

type BulkResult = { id: string; ok: true; status: string | null } | { id: string; ok: false; error: string };

function apply(action: "publish" | "unpublish" | "draft" | "submit" | "delete", id: string, actor: SessionUser, override?: boolean) {
  switch (action) {
    case "delete":
      return posts.remove({ id, actor });
    case "publish":
      return posts.transition({ id, actor, action: "publish", override });
    case "submit":
      return posts.transition({ id, actor, action: "submit" });
    case "unpublish":
      return posts.transition({ id, actor, action: "unpublish" });
    case "draft":
      // Whatever leads back to a draft: live posts are unpublished, posts in review are withdrawn.
      return posts.transition({ id, actor, action: "unpublish" }).catch((error: unknown) => {
        if (error instanceof HttpError && (error.status === 409 || error.status === 403)) {
          return posts.transition({ id, actor, action: "withdraw" });
        }
        throw error;
      });
  }
}

/**
 * Applies one action to many posts. Each post follows the same rules, and gets the same side
 * effects, as when it is changed alone. One refusal does not stop the others: the response says
 * what happened to each.
 */
export const POST = route({ access: "session", body: bulkPostSchema }, async ({ user, body }) => {
  const results: BulkResult[] = [];
  const effects: ContentEffects[] = [];

  for (const id of new Set(body.postIds)) {
    try {
      const change: ContentChange<PostRow> = await apply(body.action, id, user, body.override);
      effects.push(change.effects);
      results.push({ id, ok: true, status: body.action === "delete" ? null : change.row.status });
    } catch (error) {
      if (!(error instanceof HttpError)) {
        logger.error({ err: error, postId: id, action: body.action }, "Bulk action failed for a post");
      }
      results.push({ id, ok: false, error: error instanceof HttpError ? error.message : "Something went wrong" });
    }
  }
  applyContentEffects(...effects);

  const count = results.filter((result) => result.ok).length;
  return Response.json({ success: count === results.length, count, results }, { status: count > 0 ? 200 : 409 });
});
