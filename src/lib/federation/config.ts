export type FederationConfig = { readonly indexUrl: string; readonly apiKey: string | null; readonly site: string };

/** The index this site takes part in, or null when none is configured. */
export function federationConfig(): FederationConfig | null {
  const indexUrl = (process.env.FEDERATION_INDEX_URL ?? "").trim().replace(/\/+$/, "");
  const apiKey = (process.env.FEDERATION_API_KEY ?? "").trim();
  return /^https?:\/\//.test(indexUrl) ? { indexUrl, apiKey: apiKey || null, site: process.env.TENANT_SLUG?.trim() || "default" } : null;
}

/** Sending articles needs a key. Asking the index may be free. */
export const canPublish = (config: FederationConfig | null): config is FederationConfig & { apiKey: string } => Boolean(config?.apiKey);
