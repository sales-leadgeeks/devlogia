// Client-safe API key types and constants. This module must stay free of
// database and Node-only imports because client components import it.

import { grantScope, type Action } from "@/lib/rbac";

export const API_KEY_SCOPES = [
  "posts:read",
  "posts:write",
  "analytics:read",
  "federation:sync",
  "ai:use",
  "webhooks:trigger",
  "admin:full",
] as const;

export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

export const AVAILABLE_SCOPES: Array<{ scope: ApiKeyScope; label: string; description: string }> = [
  { scope: "posts:read", label: "Read Posts", description: "Access published posts and content via API" },
  { scope: "posts:write", label: "Write Posts", description: "Create and edit posts & drafts" },
  { scope: "analytics:read", label: "Read Analytics", description: "Access analytics, visits, and reader insights" },
  { scope: "federation:sync", label: "Federation Sync", description: "Publish and sync posts with federation network" },
  { scope: "ai:use", label: "AI Assistant", description: "Access AI writer, translator, and summarizer tools" },
  { scope: "webhooks:trigger", label: "Webhooks", description: "Refresh cached pages and replay webhook deliveries" },
  { scope: "admin:full", label: "Full Admin", description: "Every scope above, on every endpoint that accepts API keys" },
];

/** The permission a person needs before they may put a scope on a key. */
const SCOPE_REQUIRES: Record<ApiKeyScope, Action> = {
  "posts:read": "post:view",
  "posts:write": "post:update",
  "analytics:read": "analytics:view",
  "federation:sync": "federation:view",
  "ai:use": "ai:use",
  "webhooks:trigger": "webhook:test",
  "admin:full": "settings:manage",
};

/** Scopes this user may grant. Nobody can issue a key that reaches further than their own role. */
export function grantableScopes(user: Parameters<typeof grantScope>[0]): ApiKeyScope[] {
  return API_KEY_SCOPES.filter((scope) => grantScope(user, SCOPE_REQUIRES[scope]) === "any");
}

export const MAX_KEY_LIFETIME_DAYS = 365;
export const DEFAULT_KEY_LIFETIME_DAYS = 90;
/** How long the old secret keeps working after a rotation, so clients can be switched over. */
export const ROTATION_OVERLAP_HOURS = 24;

export type ApiKeyRecord = {
  id: string;
  name: string;
  key: string; // Plaintext for env keys (server-side only); always masked for managed keys
  displayKey: string; // e.g. devlogia_sk_...a3f1
  scopes: ApiKeyScope[];
  source: "env" | "managed";
  status: "active" | "revoked";
  createdAt: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
  /** The account a managed key acts for. Null for environment keys and deleted accounts. */
  createdById?: string | null;
};

/** A record as the browser may see it: without `key`, which is the plaintext for environment keys. */
export type PublicApiKey = Omit<ApiKeyRecord, "key">;

export function withoutSecret(record: ApiKeyRecord): PublicApiKey {
  const copy: Partial<ApiKeyRecord> = { ...record };
  delete copy.key;
  return copy as PublicApiKey;
}

export function maskKey(key: string): string {
  if (key.length <= 8) {
    return "••••••••";
  }
  return `${key.slice(0, 7)}…${key.slice(-4)}`;
}
