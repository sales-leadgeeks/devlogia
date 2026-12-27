import { createSign, generateKeyPairSync } from "node:crypto";

import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import type { z } from "zod";

import { buildOpenApiDocument } from "@/lib/openapi/document";
import json from "@/lib/openapi/openapi.json";
import { OPERATIONS, type Operation } from "@/lib/openapi/operations";
import { requestSubscription, unsubscribeUrl } from "@/lib/newsletter/subscribers";
import { API_KEY_SCOPES } from "@/lib/security/api-key-scopes";
import { issueApiKey } from "@/lib/security/api-keys";
import { signValue } from "@/lib/security/signed-link";

import { fakeAIProvider } from "../helpers/ai-provider";
import { lastLinkSecret } from "./helpers/email";
import { createComment, createPage, createPost, createUser, prisma, unique } from "./helpers/fixtures";
import { call } from "./helpers/request";

// The jobs themselves have tests of their own, and would work on the data of other files.
vi.mock("@/lib/jobs/runner", async (original) => ({
  ...(await original<typeof import("@/lib/jobs/runner")>()),
  runJob: async () => ({ status: "ok", summary: { done: 1 }, durationMs: 3 }),
}));

vi.mock("@/lib/contact", () => ({ contactAddress: async () => "owner@devlogia.test" }));

type Example = { readonly params?: Record<string, string>; readonly query?: string; readonly body?: unknown; readonly headers?: Record<string, string> };

let key: string;
let post: { id: string; slug: string };
const privateKeys = generateKeyPairSync("rsa", { modulusLength: 2048 });

beforeAll(async () => {
  const owner = await createUser("superadmin");
  key = (await issueApiKey({ name: "API", scopes: [...API_KEY_SCOPES], createdById: owner.id, expiresDays: 1 })).secretKey;
  post = await createPost(owner, { status: "PUBLISHED", publishedAt: new Date(Date.now() - 60_000), title: "Searchable zebra", tags: { create: { tag: { create: { name: unique("tag"), slug: unique("tag") } } } } });
  await createComment(post.id);
  await createPage({ status: "PUBLISHED", publishedAt: new Date(Date.now() - 60_000) });
  await prisma.pageView.create({ data: { id: crypto.randomUUID(), path: `/blog/${post.slug}`, postId: post.id, visitor: "a", referrer: "google.com", depth: 90, seconds: 10 } });
});
beforeEach(() => {
  for (const [name, value] of Object.entries({
    AI_PROVIDER: "openai", AI_API_KEY: "test", CRON_SECRET: "cron", METRICS_API_KEY: "metrics", EMAIL_PROVIDER: "log", BETA_MODULES: "all",
    FEDERATION_INDEX_URL: "https://index.example", FEDERATION_SIGNING_PUBLIC_KEY: String(privateKeys.publicKey.export({ type: "spki", format: "pem" })),
  })) {
    vi.stubEnv(name, value);
  }
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const subscriber = async () => {
  const email = `${unique("reader")}@devlogia.test`;
  await requestSubscription({ email, frequency: "EVERY_POST", locale: "en" });
  return email;
};
const newsletterToken = async () => {
  const { id } = await prisma.subscriber.findUniqueOrThrow({ where: { email: await subscriber() } });
  return new URL(unsubscribeUrl(id, "en")).searchParams.get("token")!;
};
const answerWith = (answer: { readonly text: string } | { readonly json: unknown }) => void fakeAIProvider(answer);
const byId = () => ({ params: { id: post.id } });
const cron = { headers: { Authorization: "Bearer cron" } };

/** A request for every documented operation, which has to work. */
const EXAMPLES: Record<string, () => Example | Promise<Example>> = {
  "GET /api/posts": () => ({ query: "?limit=5" }),
  "POST /api/posts": () => ({ body: { title: "Made with the API", contentMdx: "Text", tags: ["api"] } }),
  "GET /api/posts/{id}": byId,
  "PATCH /api/posts/{id}": async () => {
    const { id, title, slug, contentMdx, updatedAt } = await prisma.post.findUniqueOrThrow({ where: { id: post.id } });
    return { params: { id }, body: { title, slug, contentMdx, expectedUpdatedAt: updatedAt.toISOString() } };
  },
  "GET /api/posts/search": () => ({ query: "?q=zebra" }),
  "GET /api/pages": () => ({}),
  "GET /api/posts/{id}/comments": byId,
  "POST /api/posts/{id}/comments": () => ({ ...byId(), body: { authorName: "Reader", authorEmail: `${unique("reader")}@devlogia.test`, content: `A thought ${unique("x")}` } }),
  "GET /api/posts/{id}/reactions": byId,
  "POST /api/posts/{id}/reactions": () => ({ ...byId(), body: { type: "heart" } }),
  "POST /api/posts/{id}/feedback": () => ({ ...byId(), body: { message: "The second part was hard to follow." } }),
  "POST /api/subscribe": () => ({ body: { email: `${unique("reader")}@devlogia.test` } }),
  "POST /api/subscribe/confirm": async () => ({ body: { token: await lastLinkSecret(await subscriber()) } }),
  "POST /api/unsubscribe/newsletter": async () => ({ query: `?token=${encodeURIComponent(await newsletterToken())}` }),
  "PATCH /api/unsubscribe/newsletter": async () => ({ query: `?token=${encodeURIComponent(await newsletterToken())}`, body: { frequency: "WEEKLY" } }),
  "POST /api/unsubscribe/replies": () => ({ body: { token: signValue("comment-replies", "reader@devlogia.test") } }),
  "POST /api/contact": () => ({ body: { name: "Reader", email: "reader@devlogia.test", message: "Hello, I have a question." } }),
  "POST /api/ai/writer": () => (answerWith({ text: "Once upon a time." }), { body: { action: "draft", title: "A story" } }),
  "POST /api/ai/improve": () => (answerWith({ json: { suggestions: [{ before: "Long enough", after: "Short", reason: "Shorter" }] } }), { body: { content: "Long enough to be read." } }),
  "POST /api/ai/outline": () => (answerWith({ json: { sections: [{ heading: "A", points: ["B"] }] } }), { body: { title: "Topic" } }),
  "POST /api/ai/seo": () => (answerWith({ json: { titles: ["T"], summary: "S", slug: "t", tags: ["x"] } }), { body: { content: "Words and words. ".repeat(10) } }),
  "POST /api/ai/translate": () => (answerWith({ text: "Halo" }), { body: { targetLanguage: "id", contentMdx: "Hello" } }),
  "GET /api/analytics": () => ({ query: "?days=7" }),
  "POST /api/webhooks/revalidate": () => ({ body: { slug: "a-post" } }),
  "POST /api/admin/webhooks/deliveries/{id}/replay": async () => {
    const { deliveries } = await prisma.outboxEvent.create({
      data: { eventType: "post.published", payload: {}, status: "PROCESSED", deliveries: { create: { url: "https://example.com", status: "DEAD" } } },
      include: { deliveries: true },
    });
    return { params: { id: deliveries[0].id } };
  },
  "POST /api/federation/query": () => {
    vi.stubGlobal("fetch", async () => Response.json({ items: [{ postId: "p", slug: "s", tenantSlug: "acme", title: "Hello", url: "https://acme.example/s" }] }));
    const body = JSON.stringify({ query: unique("q") });
    const timestamp = new Date().toISOString();
    const signature = createSign("RSA-SHA256").update(["POST", "/api/federation/query", timestamp, body].join("\n")).sign(privateKeys.privateKey, "base64");
    return { body, headers: { "X-Devlogia-Timestamp": timestamp, "X-Devlogia-Signature": signature } };
  },
  "GET /api/health": () => ({}),
  "GET /api/ready": () => ({}),
  "GET /api/metrics": () => ({ headers: { Authorization: "Bearer metrics" } }),
  "POST /api/cron/run": async () => {
    await prisma.jobRun.deleteMany({ where: { name: "federation" } });
    return cron;
  },
  "POST /api/cron/{job}": () => ({ params: { job: "federation" }, ...cron }),
};

const nameOf = ({ method, path }: Operation) => `${method} ${path}`;
const withRoute = OPERATIONS.filter(({ load }) => load);

test("there is an example for every documented operation", () => {
  expect(Object.keys(EXAMPLES).sort()).toEqual(withRoute.map(nameOf).sort());
});

test.each(withRoute.map((operation) => [nameOf(operation), operation] as const))("%s answers what the documentation says", async (name, { load, method, path, answer, answerType, status = 200 }) => {
  const { params, query = "", body, headers } = await EXAMPLES[name]();
  const handler = (await load!())[method] as Parameters<typeof call>[0];
  const address = path.replace(/\{(\w+)\}/g, (_, param: string) => params![param]);
  const response = await call(handler, { method, path: address + query, params, body, headers: { Authorization: `Bearer ${key}`, ...headers } });
  // A new comment waits for approval unless the settings say otherwise.
  expect([status, name.endsWith("/comments") ? 202 : status], JSON.stringify(response.body)).toContain(response.status);
  expect(response.headers.get("content-type")).toContain(answerType ?? "application/json");
  for (const part of answerType === "application/x-ndjson" ? response.body : [response.body]) {
    const result = (answer as z.ZodType).safeParse(part);
    expect(result.error?.issues ?? [], JSON.stringify(part)).toEqual([]);
  }
});

test("openapi.json is what the routes say. Run `pnpm openapi:generate` when this fails", async () => {
  expect(JSON.parse(JSON.stringify(await buildOpenApiDocument()))).toEqual(json);
});
