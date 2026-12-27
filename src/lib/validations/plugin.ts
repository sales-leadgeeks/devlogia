import { z } from "zod";

const url = z.url({ protocol: /^https?$/, error: "Enter a full address that starts with https://" }).max(512).nullable();

export const pluginSchema = z.object({
  name: z.string().trim().min(3, "Enter at least three characters").max(191),
  version: z.string().trim().min(1, "Enter a version").max(32),
  summary: z.string().trim().max(512).nullable().default(null),
  websiteUrl: url.default(null),
  repositoryUrl: url.default(null),
  visibility: z.enum(["PUBLIC", "PRIVATE"]).default("PRIVATE"),
  /** The organization that gets the money when the plugin is sold. */
  publisherTenantId: z.string().trim().min(1).max(191).nullable().default(null),
});

/** The name of a plugin decides its address in the catalogue, but only when it is added. */
export const pluginUpdateSchema = z
  .object({
    name: pluginSchema.shape.name,
    version: pluginSchema.shape.version,
    summary: z.string().trim().max(512).nullable(),
    websiteUrl: url,
    repositoryUrl: url,
    visibility: z.enum(["PUBLIC", "PRIVATE"]),
    publisherTenantId: z.string().trim().min(1).max(191).nullable(),
  })
  .partial()
  .refine((body) => Object.values(body).some((value) => value !== undefined), "No updatable fields provided");
