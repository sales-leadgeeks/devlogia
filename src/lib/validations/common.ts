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
