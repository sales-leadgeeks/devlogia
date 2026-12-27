import { generateKeyPairSync } from "node:crypto";

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { DevlogiaSDK } from "../../packages/sdk/src";
import { issueApiKey } from "@/lib/security/api-keys";
import type { ApiKeyScope } from "@/lib/security/api-key-scopes";
import type { Role } from "@/lib/rbac";

import { fakeAIProvider } from "../helpers/ai-provider";
import { createPost, createUser, prisma, unique } from "./helpers/fixtures";
import { signOut } from "./helpers/session";

type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;

/** Every route handler of the application. A method of the SDK without one fails here. */
const ROUTES = Object.entries(import.meta.glob<Record<string, Handler>>("../../src/app/api/**/route.ts")).map(([file, load]) => {
  const path = file.replace(/^.*\/app/, "").replace(/\/route\.ts$/, "");
  const names = Array.from(path.matchAll(/\[(\w+)\]/g), ([, name]) => name);
  return { names, load, pattern: new RegExp(`^${path.replace(/\[\w+\]/g, "([^/]+)")}$`) };
});

/** Answers requests with the real handlers instead of a server. */
const fetcher = (async (input: URL | string | Request, init?: RequestInit) => {
  const url = new URL(String(input));
  // Next.js prefers an address without parameters, such as /api/posts/search.
  const found = ROUTES.filter(({ pattern }) => pattern.test(url.pathname)).sort((a, b) => a.names.length - b.names.length)[0];
  const handler = found && (await found.load())[init?.method ?? "GET"];
  if (!handler) {
    throw new Error(`No route for ${init?.method} ${url.pathname}`);
  }
  const values = found.pattern.exec(url.pathname)!.slice(1).map(decodeURIComponent);
  return handler(new Request(url, init), { params: Promise.resolve(Object.fromEntries(found.names.map((name, index) => [name, values[index]]))) });
}) as typeof fetch;

async function sdkFor(role: Role, scopes: ApiKeyScope[], options: { federationPrivateKey?: string } = {}) {
  const user = await createUser(role);
  const { secretKey } = await issueApiKey({ name: "SDK", scopes, createdById: user.id, expiresDays: 1 });
  return { user, sdk: new DevlogiaSDK({ baseUrl: "https://devlogia.test", token: secretKey, fetcher, ...options }) };
}

beforeEach(() => signOut());
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("content", () => {
  test("a post is created, read, changed and found", async () => {
    const { sdk, user } = await sdkFor("admin", ["posts:read", "posts:write"]);
    const word = unique("zebra").replace(/-/g, "");
    const created = await sdk.posts.create({ title: `About ${word}`, contentMdx: "First version", tags: ["sdk"] });
    expect(await prisma.post.findUniqueOrThrow({ where: { id: created.id } })).toMatchObject({ authorId: user.id, status: "DRAFT" });

    const post = await sdk.posts.get(created.id);
    expect(post).toMatchObject({ contentMdx: "First version", tags: ["sdk"], status: "DRAFT" });
    const { title, slug, updatedAt } = post;
    const saved = await sdk.posts.update(post.id, { title, slug, contentMdx: "Second version", expectedUpdatedAt: updatedAt });
    expect(saved.id).toBe(post.id);
    await expect(sdk.posts.update(post.id, { title, slug, contentMdx: "Lost?", expectedUpdatedAt: updatedAt })).rejects.toMatchObject({ status: 409, code: "conflict" });

    await prisma.post.update({ where: { id: post.id }, data: { status: "PUBLISHED", publishedAt: new Date(Date.now() - 1_000) } });
    expect((await sdk.posts.search({ q: word })).results.map(({ id }) => id)).toEqual([post.id]);
  });

  test("public articles and pages can be read without a key", async () => {
    const post = await createPost(await createUser("writer"), { status: "PUBLISHED", publishedAt: new Date(Date.now() - 1_000) });
    const sdk = new DevlogiaSDK({ baseUrl: "https://devlogia.test", fetcher });
    expect(await sdk.posts.get(post.id)).toMatchObject({ slug: post.slug });
    expect((await sdk.posts.list({ limit: 5 })).posts.length).toBeGreaterThan(0);
    expect(await sdk.pages.list({ limit: 5 })).toHaveProperty("nextCursor");
    await expect(sdk.posts.create({ title: "No key" })).rejects.toMatchObject({ status: 401 });
  });

  test("a scope that is missing is named", async () => {
    const { sdk } = await sdkFor("admin", ["posts:read"]);
    await expect(sdk.posts.create({ title: "Not allowed" })).rejects.toMatchObject({ status: 403 });
    await expect(sdk.analytics.report()).rejects.toMatchObject({ status: 403 });
  });
});

test("analytics", async () => {
  const { sdk } = await sdkFor("admin", ["analytics:read"]);
  expect(await sdk.analytics.report({ days: 7 })).toMatchObject({ days: 7, totals: { views: expect.any(Number) } });
});

test("AI tools", async () => {
  vi.stubEnv("AI_PROVIDER", "openai");
  vi.stubEnv("AI_API_KEY", "test");
  const { sdk } = await sdkFor("writer", ["ai:use"]);
  fakeAIProvider({ text: "Once upon a time." });
  let text = "";
  for await (const piece of sdk.ai.write({ action: "draft", title: "A story" })) {
    text += piece;
  }
  expect(text).toBe("Once upon a time.");
  fakeAIProvider({ json: { suggestions: [] } });
  expect(await sdk.ai.improve({ content: "Long enough to be read." })).toMatchObject({ suggestions: [], budget: { limit: 500_000 } });
  fakeAIProvider({ json: { sections: [{ heading: "A", points: [] }] } });
  expect((await sdk.ai.outline({ title: "Topic" })).mdx).toBe("## A");
  fakeAIProvider({ json: { titles: ["T"], summary: "S", slug: "t", tags: [] } });
  expect((await sdk.ai.describe({ content: "Words and words. ".repeat(10) })).suggestion.titles).toEqual(["T"]);
  fakeAIProvider({ text: "Halo" });
  expect((await sdk.ai.translate({ targetLanguage: "id", contentMdx: "Hello" })).contentMdx).toBe("Halo");
});

test("webhooks", async () => {
  const { sdk } = await sdkFor("superadmin", ["webhooks:trigger"]);
  expect(await sdk.webhooks.refreshPages({ slug: "a-post" })).toEqual({ revalidated: true });
  const { deliveries } = await prisma.outboxEvent.create({
    data: { eventType: "post.published", payload: {}, status: "PROCESSED", deliveries: { create: { url: "https://example.com", status: "DEAD" } } },
    include: { deliveries: true },
  });
  expect(await sdk.webhooks.replay(deliveries[0].id)).toEqual({ success: true });
  await expect(sdk.webhooks.replay("missing")).rejects.toMatchObject({ status: 404 });
});

test("federation requests are signed the way the server checks them", async () => {
  const newKeys = () => {
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    return { privateKey: String(privateKey.export({ type: "pkcs8", format: "pem" })), publicKey: String(publicKey.export({ type: "spki", format: "pem" })) };
  };
  const { privateKey, publicKey } = newKeys();
  vi.stubEnv("FEDERATION_SIGNING_PUBLIC_KEY", publicKey);
  vi.stubEnv("FEDERATION_INDEX_URL", `https://${unique("index")}.example`);
  vi.stubGlobal("fetch", async () => Response.json({ items: [{ postId: "p", slug: "s", tenantSlug: "acme", title: "Hello" }] }));
  const { sdk } = await sdkFor("superadmin", ["federation:sync"], { federationPrivateKey: privateKey });
  expect(await sdk.federation.query({ query: "größe" })).toMatchObject({ items: [{ title: "Hello" }], fallback: false });

  const stranger = await sdkFor("superadmin", ["federation:sync"], { federationPrivateKey: newKeys().privateKey });
  await expect(stranger.sdk.federation.query({ query: "x" })).rejects.toMatchObject({ status: 401 });
});
