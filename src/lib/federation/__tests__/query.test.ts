import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { publishFederationIndex } from "@/lib/federation/indexer";
import { queryFederation } from "@/lib/federation/query";

vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/prisma", () => ({ prisma: { post: { findMany: vi.fn(async () => []) } } }));

const item = { postId: "p1", slug: "hello", tenantSlug: "acme", title: "Hello", url: "https://acme.example/blog/hello", summary: null, tags: ["news"], score: 0.9 };
let requests: Array<{ url: string; body: Record<string, unknown>; authorization: string | null }>;
let answer: () => Response;

beforeEach(() => {
  // A name of its own keeps the answers of other tests out of the cache.
  vi.stubEnv("FEDERATION_INDEX_URL", `https://${crypto.randomUUID()}.example/`);
  vi.stubEnv("FEDERATION_API_KEY", "key");
  vi.stubEnv("TENANT_SLUG", "my-site");
  requests = [];
  answer = () => Response.json({ items: [item] });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    requests.push({ url, body: JSON.parse(String(init.body)), authorization: new Headers(init.headers).get("authorization") });
    return answer();
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("asking the index", () => {
  test("sends the question once and keeps the answer", async () => {
    expect(await queryFederation({ query: "cache", tags: ["b", "a"], limit: 5 })).toMatchObject({ items: [item], cache: "miss", fallback: false });
    expect(requests[0]).toMatchObject({ authorization: "Bearer key", body: { query: "cache", limit: 5, tenant: "my-site", tags: ["a", "b"] } });
    expect(await queryFederation({ query: "cache", tags: ["a", "b"], limit: 5 })).toMatchObject({ items: [item], cache: "hit" });
    expect(requests).toHaveLength(1);
  });

  test("takes only what has the right form, and no addresses that run code", async () => {
    answer = () => Response.json({ items: [{ ...item, url: "javascript:alert(1)" }, { title: "No ID" }, { ...item, postId: "p2", tags: "x" }] });
    const result = await queryFederation();
    expect(result!.items).toEqual([{ ...item, url: null }, { ...item, postId: "p2", tags: [] }]);
  });

  test("asks a broken index again after a minute, not at every request", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    answer = () => new Response("down", { status: 502 });
    expect(await queryFederation()).toMatchObject({ items: [], fallback: true });
    await queryFederation();
    expect(requests).toHaveLength(1);
    vi.setSystemTime(Date.now() + 61_000);
    answer = () => Response.json({ items: [item] });
    expect(await queryFederation()).toMatchObject({ items: [item], fallback: false });
  });

  test("does nothing without an address", async () => {
    vi.stubEnv("FEDERATION_INDEX_URL", "");
    expect(await queryFederation()).toBeNull();
    expect(await publishFederationIndex()).toBeNull();
    expect(requests).toEqual([]);
  });
});

describe("sending articles", () => {
  test("needs a key, and says when the index refuses", async () => {
    vi.stubEnv("FEDERATION_API_KEY", "");
    expect(await publishFederationIndex()).toBeNull();
    vi.stubEnv("FEDERATION_API_KEY", "key");
    expect(await publishFederationIndex()).toEqual({ sent: 0 });
    expect(requests[0].url).toMatch(/\/ingest$/);
    answer = () => new Response("no", { status: 403 });
    await expect(publishFederationIndex()).rejects.toThrow("403");
  });
});
