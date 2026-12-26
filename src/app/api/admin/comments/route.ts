import { z } from "zod";

import { listComments } from "@/lib/admin/comments";
import { forbidden } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { grantScope } from "@/lib/rbac";
import { commentStatusSchema } from "@/lib/validations/comment";
import { pageQuery } from "@/lib/validations/common";

const querySchema = z.object({
  ...pageQuery,
  status: commentStatusSchema.optional(),
  q: z.string().trim().max(200).optional(),
});

export const GET = route({ access: "session", query: querySchema }, async ({ user, query: { q, ...query } }) => {
  const scope = grantScope(user, "comment:view");
  if (scope === "none") {
    throw forbidden();
  }
  // Writers see the discussion on their own posts only: comments carry visitor email addresses.
  return listComments({ ...query, search: q, authorId: scope === "own" ? user.id : undefined });
});
