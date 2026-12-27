import { z } from "zod";

import { LIFECYCLE_ACTIONS } from "@/lib/cms/lifecycle";
import { contentSchema } from "@/lib/validations/common";
import { postStatusValues } from "@/lib/validations/post";

const isoDate = z.iso
  .datetime({ message: "Invalid date" })
  .transform((value) => new Date(value))
  .nullish();

/** Paths the application serves itself. A page with such a slug could never be opened. */
export const RESERVED_SLUGS = [
  "admin",
  "api",
  "api-docs",
  "blog",
  "contact",
  "cookies",
  "developers",
  // The languages of the site.
  "en",
  "id",
  "icons",
  "internal",
  "landing",
  "maintenance",
  "offline",
  "preview",
  "sandbox",
  "search",
  "subscribe",
  "unsubscribe",
  "uploads",
];

const slugSchema = z
  .string()
  .trim()
  .min(2)
  .max(120)
  .regex(/^[a-z0-9-]+$/, "Slug must contain lowercase letters, numbers, or hyphens")
  .refine((slug) => !RESERVED_SLUGS.includes(slug), "This address is used by the site itself");

const statusFields = {
  /** The original on/off switch, kept for existing clients. `action` is the precise form. */
  published: z.boolean().optional(),
  status: z.enum(postStatusValues).optional(),
  action: z.enum(LIFECYCLE_ACTIONS).optional(),
  publishedAt: isoDate,
  override: z.boolean().optional(),
  feedback: z.string().trim().max(1000).optional(),
};

export const createPageSchema = z.object({
  title: z.string().trim().min(3).max(180).optional(),
  slug: slugSchema.optional(),
  contentMdx: contentSchema.optional(),
  ...statusFields,
});

export const updatePageSchema = z.object({
  title: z.string().trim().min(3).max(180),
  slug: slugSchema,
  contentMdx: contentSchema,
  ...statusFields,
  expectedUpdatedAt: z.iso
    .datetime({ message: "Send the updatedAt value of the version you edited" })
    .transform((value) => new Date(value)),
});
