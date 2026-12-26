import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { POST as headlines } from "@/app/api/ai/headlines/route";
import { POST as outline } from "@/app/api/ai/outline/route";
import { POST as seo } from "@/app/api/ai/seo/route";
import { POST as tone } from "@/app/api/ai/tone/route";
import { POST as translate } from "@/app/api/ai/translate/route";
import { POST as write } from "@/app/api/ai/writer/route";
import type { SessionUser } from "@/lib/api/handler";

import { createPost, createUser, prisma } from "./helpers/fixtures";
import { call } from "./helpers/request";
import { signIn } from "./helpers/session";

const usage = { tokensIn: 10, tokensOut: 5, costUsd: 0.5 };
const provider = vi.hoisted(() => ({
  writer: vi.fn(),
  generateHeadlines: vi.fn(),
  generateOutline: vi.fn(),
  optimizeSeo: vi.fn(),
  analyzeTone: vi.fn(),
}));
vi.mock("@/lib/ai/provider", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ai/provider")>()),
  resolveAIProvider: () => provider,
}));

let writer: SessionUser;

beforeEach(async () => {
  vi.stubEnv("AI_PROVIDER", "openai");
  provider.writer.mockReset().mockResolvedValue({ content: "Generated text", usage });
  provider.generateHeadlines.mockReset().mockResolvedValue({ variants: ["One", "Two", "Three"], usage });
  provider.generateOutline.mockReset().mockResolvedValue({ outline: { sections: [{ heading: "A", bullets: ["b"] }] }, usage });
  provider.optimizeSeo.mockReset().mockResolvedValue({
    suggestion: { title: "Better", metaDescription: "Meta", slug: "better", keywords: [], faqs: [] },
    usage,
  });
  provider.analyzeTone.mockReset().mockResolvedValue({
    analysis: { tone: "informative", readability: 60, suggestions: [], adjustments: [] },
    usage,
  });
  writer = await createUser("writer");
  signIn(writer);
});
afterEach(() => vi.unstubAllEnvs());

const draft = { action: "draft", title: "A title" };

test("every AI route is off without a provider and closed to viewers", async () => {
  const routes = [headlines, outline, seo, tone, translate, write];
  signIn(await createUser("viewer"));
  for (const handler of routes) {
    expect((await call(handler, { body: {} })).status).toBe(403);
  }
  vi.stubEnv("AI_PROVIDER", "none");
  for (const handler of routes) {
    expect(await call(handler, { body: {} })).toMatchObject({ status: 503, body: { error: "AI assistant disabled" } });
  }
});

describe("budget", () => {
  test("stops before calling the provider once it is spent", async () => {
    vi.stubEnv("AI_COST_BUDGET_MONTH_USD", "0.8");

    const first = await call(write, { body: draft });
    expect([first.status, first.body, first.headers.get("x-ai-cost-usd")]).toEqual([200, "Generated text", "0.500000"]);
    const second = await call(write, { body: draft });
    expect([second.status, second.headers.get("x-ai-budget-status")]).toEqual([200, "exceeded"]);

    provider.writer.mockClear();
    const third = await call(write, { body: draft });
    expect(third).toMatchObject({ status: 402, body: { code: "budget_exceeded" } });
    expect(provider.writer).not.toHaveBeenCalled();
    expect(await prisma.aIUsage.count({ where: { userId: writer.id } })).toBe(2);
  });
});

describe("posts", () => {
  test("a writer cannot point AI tools at somebody else's post", async () => {
    const theirs = await createPost(await createUser("writer"));
    await prisma.headlineVariant.create({ data: { postId: theirs.id, title: "Keep me", abKey: "A" } });

    const denied = await call(headlines, { body: { postId: theirs.id, baseTitle: "Mine now" } });
    expect(denied.status).toBe(403);
    expect(await prisma.headlineVariant.count({ where: { postId: theirs.id } })).toBe(1);
    expect(provider.generateHeadlines).not.toHaveBeenCalled();
    expect((await call(headlines, { body: { postId: "missing", baseTitle: "Title" } })).status).toBe(404);
  });

  test("headlines replace the stored variants of the writer's post", async () => {
    const mine = await createPost(writer);
    const response = await call(headlines, { body: { postId: mine.id, baseTitle: "Title", count: 2 } });
    expect(response.body).toEqual({ variants: ["One", "Two"] });
    const stored = await prisma.headlineVariant.findMany({ where: { postId: mine.id }, orderBy: { abKey: "asc" } });
    expect(stored.map(({ abKey, title }) => [abKey, title])).toEqual([["A", "One"], ["B", "Two"]]);
  });

  test("an SEO suggestion avoids a slug that is taken", async () => {
    const { slug } = await createPost(writer);
    provider.optimizeSeo.mockResolvedValue({
      suggestion: { title: "T", metaDescription: "M", slug, keywords: [], faqs: [] },
      usage,
    });
    const response = await call(seo, { body: { title: "Some title", content: "Long enough content here." } });
    expect(response.body.suggestion).toMatchObject({ slug: `${slug}-1`, validation: { slugAvailable: false } });
  });
});

test("provider failures and bad input give clear errors without internals", async () => {
  provider.analyzeTone.mockRejectedValue(new Error("401 from https://api.openai.com with key sk-secret"));
  const failed = await call(tone, { body: { content: "This is long enough to analyze." } });
  expect(failed.status).toBe(502);
  expect(JSON.stringify(failed.body)).not.toContain("sk-secret");

  expect((await call(tone, { body: { content: "short" } })).status).toBe(400);
  expect((await call(translate, { body: { title: "T", contentMdx: "x", targetLanguage: "xx" } })).status).toBe(400);
  expect((await call(write, { body: { ...draft, action: "draft_from_sources" } })).status).toBe(403);
});

test("outlines become MDX", async () => {
  expect((await call(outline, { body: { topic: "Topic" } })).body).toMatchObject({ mdx: "## A\n\n- b", cached: false });
});
