import { z } from "zod";

import { forbidden } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { listMedia } from "@/lib/cms/media";
import { grantScope } from "@/lib/rbac";
import { pageQuery } from "@/lib/validations/common";

const querySchema = z.object({
  q: z.string().trim().max(200).optional(),
  type: z.enum(["image"]).optional(),
  ...pageQuery,
});

export const GET = route({ access: "session", query: querySchema }, async ({ user, query: { q, type, cursor, limit } }) => {
  const scope = grantScope(user, "media:view");
  if (scope === "none") {
    throw forbidden();
  }
  return listMedia({ search: q, isImage: type === "image", ownerId: scope === "own" ? user.id : undefined, cursor, limit });
});
