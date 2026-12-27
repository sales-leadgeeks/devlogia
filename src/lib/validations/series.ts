import { z } from "zod";

export const seriesSchema = z
  .object({
    title: z.string().trim().min(2).max(180),
    slug: z
      .string()
      .trim()
      .min(2)
      .max(180)
      .regex(/^[\p{Ll}\p{Lo}\p{N}]+(-[\p{Ll}\p{Lo}\p{N}]+)*$/u, "Use lowercase letters, numbers and hyphens"),
    description: z.string().trim().max(500).nullable(),
  })
  .partial();
