import { z } from "zod";

import { idSchema } from "@/lib/validations/common";

export const commentSchema = z.object({
  authorName: z.string("Author name is required").trim().min(1, "Author name is required").max(80),
  authorEmail: z.email("Valid email address is required").max(191).toLowerCase(),
  content: z.string("Comment content is required").trim().min(1, "Comment content is required").max(5_000),
  parentId: idSchema.nullish(),
  notifyReplies: z.boolean().default(false),
  /** Hidden from people. See `comments/spam.ts`. */
  website: z.string().max(500).optional(),
  elapsedMs: z.number().int().min(0).optional(),
});

export const commentStatusSchema = z.enum(["APPROVED", "PENDING", "SPAM"]);
export const moderationSchema = z.object({
  action: z.enum(["approve", "pending", "spam", "delete"]),
  ids: z.array(idSchema).min(1, "Select at least one comment").max(100, "Select at most 100 comments"),
});
