import type { HttpClient } from "../client";

export type FederationQuery = { query?: string; limit?: number; tags?: string[] };
export type FederationAnswer = {
  items: Array<{ postId: string; slug: string; tenantSlug: string; title: string; url?: string | null; summary?: string | null; tags: string[]; score: number }>;
  latencyMs: number;
  cache: "hit" | "miss";
  /** The index did not answer. */
  fallback: boolean;
};

const PATH = "/api/federation/query";
const toBytes = (base64: string) => Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
const toBase64 = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes)));

async function sign(privateKey: string, message: string) {
  const der = toBytes(privateKey.replace(/-----[^-]+-----|\s/g, ""));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  return toBase64(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(message)));
}

export class FederationModule {
  constructor(
    private readonly client: HttpClient,
    private readonly privateKey: string | undefined,
  ) {}

  /** Articles of other sites. Needs the scope `federation:sync` and a private key the site knows. */
  async query(input: FederationQuery = {}): Promise<FederationAnswer> {
    if (!this.privateKey) {
      throw new Error("Federation requests are signed. Pass `federationPrivateKey` to the constructor.");
    }
    const body = JSON.stringify(input);
    const timestamp = new Date().toISOString();
    return this.client.request("POST", PATH, {
      body,
      headers: {
        "X-Devlogia-Timestamp": timestamp,
        "X-Devlogia-Signature": await sign(this.privateKey, ["POST", PATH, timestamp, body].join("\n")),
      },
    });
  }
}
