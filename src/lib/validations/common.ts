import { z } from "zod";

export const idSchema = z.string().trim().min(1).max(191);
export const idParams = z.object({ id: idSchema });

/** Query flags arrive as strings: `?refresh=1`. */
export const flagSchema = z
  .enum(["0", "1", "true", "false"])
  .optional()
  .transform((value) => value === "1" || value === "true");

/** Upper bound for requests that carry a whole post or page. */
export const MAX_CONTENT_BODY_BYTES = 2 * 1024 * 1024;

/** Query parameters of every list that is read page by page. `cursor` is the previous `nextCursor`. */
export const pageQuery = {
  cursor: z.string().max(500).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};
