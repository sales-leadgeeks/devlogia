import { createHash } from "node:crypto";

import { z } from "zod";

import { federationConfig } from "@/lib/federation/config";
import { logger } from "@/lib/logger";
import { readShared, writeShared } from "@/lib/shared-cache";

const CACHE_SECONDS = 600;
/** After a failure the index gets a short pause instead of every request. */
const FAILURE_SECONDS = 60;
const TIMEOUT_MS = 5_000;

const webAddress = z.url({ protocol: /^https?$/ });

/** The answer comes from somebody else's server, so everything in it is checked. */
const itemSchema = z.object({
  postId: z.string().max(191),
  slug: z.string().max(191),
  tenantSlug: z.string().max(191),
  title: z.string().min(1).max(500),
  url: webAddress.nullish().catch(null),
  summary: z.string().max(2_000).nullish().catch(null),
  tags: z.array(z.string().max(100)).max(20).catch([]),
  score: z.number().catch(0),
});
const answerSchema = z.object({ items: z.array(z.unknown()).max(200) });

export type FederationItem = z.infer<typeof itemSchema>;
export type FederationResult = {
  readonly items: readonly FederationItem[];
  readonly latencyMs: number;
  readonly cache: "hit" | "miss";
  /** The index did not answer, so there is nothing to show. */
  readonly fallback: boolean;
};

type Query = { readonly query?: string; readonly limit?: number; readonly tags?: readonly string[] };

/** Articles of other sites from the index. Returns null when this site does not take part. */
export async function queryFederation({ query = "", limit = 12, tags = [] }: Query = {}): Promise<FederationResult | null> {
  const config = federationConfig();
  if (!config) {
    return null;
  }
  const body = JSON.stringify({ query, limit, tenant: config.site, tags: [...tags].sort() });
  const key = `federation:${createHash("sha256").update(`${config.indexUrl}\n${body}`).digest("hex")}`;
  const cached = await readShared<FederationResult>(key);
  if (cached) {
    return { ...cached, cache: "hit" };
  }

  const startedAt = Date.now();
  let result: FederationResult;
  try {
    const response = await fetch(`${config.indexUrl}/query`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}) },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`The federation index answered ${response.status}`);
    }
    const { items } = answerSchema.parse(await response.json());
    result = {
      // One broken entry does not cost the others.
      items: items.flatMap((item) => itemSchema.safeParse(item).data ?? []).slice(0, limit),
      latencyMs: Date.now() - startedAt,
      cache: "miss",
      fallback: false,
    };
  } catch (error) {
    logger.warn({ reason: (error as Error).message }, "The federation index did not answer");
    result = { items: [], latencyMs: Date.now() - startedAt, cache: "miss", fallback: true };
  }
  await writeShared(key, result, result.fallback ? FAILURE_SECONDS : CACHE_SECONDS);
  return result;
}
