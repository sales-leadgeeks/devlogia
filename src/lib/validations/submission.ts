import { z } from "zod";

import { API_KEY_SCOPES } from "@/lib/security/api-key-scopes";

export const manifestSchema = z.object({
  name: z.string().min(1).max(191),
  version: z.string().min(1).max(32),
  entrypoint: z.string().min(1).max(512).optional(),
  configSchema: z.record(z.string(), z.json()).optional(),
});

/** Manifests are stored as the author typed them, once they are known to parse. */
const manifestTextSchema = z
  .string()
  .min(1)
  .max(20_000)
  .refine((text) => {
    try {
      return manifestSchema.safeParse(JSON.parse(text)).success;
    } catch {
      return false;
    }
  }, "Manifest must be JSON with at least a name and a version");

/** Scopes a plugin asks for: `content:read` style names, or API key scopes. */
const scopeSchema = z.union([z.enum(API_KEY_SCOPES), z.string().regex(/^[a-z_]+:[a-z_]+$/).max(64)]);

export const submissionSchema = z.object({
  repoUrl: z.url({ protocol: /^https?$/ }).max(512),
  version: z.string().trim().min(1).max(32),
  manifest: manifestTextSchema,
  scopes: z.array(scopeSchema).max(20).default([]),
});

export const submissionUpdateSchema = z
  .object({
    repoUrl: submissionSchema.shape.repoUrl.optional(),
    version: submissionSchema.shape.version.optional(),
    manifest: manifestTextSchema.optional(),
    scopes: z.array(scopeSchema).max(20).optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), "No updatable fields provided");

export const submissionReviewSchema = z.object({
  status: z.enum(["draft", "approved", "rejected"]),
  badges: z.array(z.string().trim().min(1).max(50)).max(20).default([]),
  notes: z.string().max(5_000).optional(),
  /** A decision counts for the version on screen. */
  expectedUpdatedAt: z.iso.datetime(),
});
