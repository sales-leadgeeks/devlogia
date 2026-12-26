import { z } from "zod";

import { LOCALES } from "@/i18n/config";
import { LIFECYCLE_ACTIONS } from "@/lib/cms/lifecycle";
import { idSchema } from "@/lib/validations/common";

export const postStatusValues = [
  "DRAFT",
  "IN_REVIEW",
  "CHANGES_REQUESTED",
  "APPROVED",
  "PUBLISHED",
  "SCHEDULED",
] as const;
export const revisionReasonValues = ["autosave", "manual", "publish"] as const;

/** Empty form fields arrive as "" and mean "not set". */
const emptyToNull = (value: unknown) => (typeof value === "string" && value.trim() === "" ? null : value);

const optionalText = (max: number) => z.preprocess(emptyToNull, z.string().trim().max(max).nullish());

/** An absolute http(s) URL or a path on this site. Other schemes, such as javascript:, are refused. */
const linkSchema = z
  .string()
  .trim()
  .max(512)
  .refine(
    (value) => /^\/(?!\/)/.test(value) || z.url({ protocol: /^https?$/ }).safeParse(value).success,
    "Enter a full http(s) URL or a path that starts with /",
  );
const optionalLink = z.preprocess(emptyToNull, linkSchema.nullish());

const isoDate = z.iso
  .datetime({ message: "Invalid date" })
  .transform((value) => new Date(value))
  .nullish();

/** Paths under /blog that are not posts. A post with such a slug could never be opened. */
export const RESERVED_POST_SLUGS = ["archive", "authors", "page", "saved", "series", "tags"];

export const slugSchema = z
  .string()
  .trim()
  .min(3, "Slug is required")
  .max(150)
  .regex(/^[a-z0-9-]+$/, "Slug can only contain lowercase letters, numbers, and hyphens")
  .refine((slug) => !RESERVED_POST_SLUGS.includes(slug), "This address is used by the blog itself");

const contentFields = {
  summary: optionalText(320),
  coverUrl: optionalLink,
  seoTitle: optionalText(180),
  seoDescription: optionalText(500),
  canonicalUrl: optionalLink,
  ogImageUrl: optionalLink,
  /** The language it is written in. */
  locale: z.enum(LOCALES).optional(),
  tags: z.array(z.string().trim().min(1).max(100)).max(30).optional(),
  series: z
    .object({ title: z.string().trim().min(2).max(180), position: z.number().int().min(1).max(999).nullish() })
    .nullish(),
  publishedAt: isoDate,
  revisionReason: z.enum(revisionReasonValues).optional(),
};

/** The fields of a translation. Everything else, such as the address and the cover, belongs to the post. */
export const translationContentSchema = z.object({
  title: z.string().trim().min(3, "Title is required").max(180),
  contentMdx: z.string().max(1_000_000),
  summary: z.preprocess(emptyToNull, z.string().trim().max(320).nullable()),
  seoTitle: z.preprocess(emptyToNull, z.string().trim().max(180).nullable()),
  seoDescription: z.preprocess(emptyToNull, z.string().trim().max(500).nullable()),
});

/** How to move the post on. `status` is the older form: the status to end up in. */
const transitionFields = {
  status: z.enum(postStatusValues).optional(),
  action: z.enum(LIFECYCLE_ACTIONS).optional(),
  /** Publish or schedule without an approval. Administrators only, and recorded. */
  override: z.boolean().optional(),
  feedback: z.string().trim().max(1000).optional(),
};

export const upsertPostSchema = z.object({
  title: z.string().trim().min(3, "Title is required").max(180),
  slug: slugSchema,
  contentMdx: z.string().max(1_000_000),
  ...contentFields,
  ...transitionFields,
  /** The `updatedAt` of the version that was edited. Required, so nobody's changes get lost. */
  expectedUpdatedAt: z.iso
    .datetime({ message: "Send the updatedAt value of the version you edited" })
    .transform((value) => new Date(value)),
});

export const createPostSchema = z.object({
  title: z.string().trim().min(1).max(180).optional(),
  slug: slugSchema.optional(),
  contentMdx: z.string().max(1_000_000).optional(),
  ...contentFields,
  ...transitionFields,
});

/** One step in the editorial workflow, for posts and pages. */
export const reviewSchema = z
  .object({
    action: z.enum(LIFECYCLE_ACTIONS),
    feedback: z.string().trim().max(1000).optional(),
    publishedAt: isoDate,
    override: z.boolean().optional(),
    expectedUpdatedAt: z.iso
      .datetime()
      .transform((value) => new Date(value))
      .optional(),
  })
  .refine((body) => body.action !== "approve" || body.expectedUpdatedAt, {
    path: ["expectedUpdatedAt"],
    message: "Send the updatedAt value of the version you reviewed",
  });

export const bulkPostSchema = z.object({
  action: z.enum(["publish", "unpublish", "draft", "submit", "delete"]),
  postIds: z.array(idSchema).min(1, "Select at least one post").max(100, "Select at most 100 posts"),
  override: z.boolean().optional(),
});
