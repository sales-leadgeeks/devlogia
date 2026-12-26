import { z } from "zod";

import { idSchema } from "@/lib/validations/common";

export const AI_MAX_CONTENT_LENGTH = 200_000;
export const AI_MAX_BODY_BYTES = 1024 * 1024;

export const aiContentSchema = z.string().max(AI_MAX_CONTENT_LENGTH);
export const aiTitleSchema = z.string().trim().min(3).max(300);
export const aiSummarySchema = z.string().max(2_000).optional();
export const aiTagsSchema = z.array(z.string().min(1).max(100)).max(20).optional();
export const aiGuideSchema = z.string().max(4_000).optional();
export const aiRelatedPostsSchema = z
  .array(z.object({ id: idSchema, title: z.string().max(300), summary: z.string().max(2_000).optional() }))
  .max(20)
  .optional();
