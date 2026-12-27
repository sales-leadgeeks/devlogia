import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { PUT as setLimit } from "@/app/api/admin/ai/limits/[id]/route";
import { PUT as saveSettings } from "@/app/api/admin/settings/[group]/route";
import { POST as improve } from "@/app/api/ai/improve/route";
import { POST as outline } from "@/app/api/ai/outline/route";
import { POST as seo } from "@/app/api/ai/seo/route";
import { POST as translate } from "@/app/api/ai/translate/route";
import { POST as write } from "@/app/api/ai/writer/route";
import { aiUsageReport } from "@/lib/ai/usage";
import type { SessionUser } from "@/lib/api/handler";
import { signResearchSources } from "@/lib/news";
import { resetRateLimits } from "@/lib/ratelimit";

import { fakeAIProvider } from "../helpers/ai-provider";
import { createPost, createUser, prisma } from "./helpers/fixtures";
import { call } from "./helpers/request";
import { signIn } from "./helpers/session";

/** The settings of the site, only for this file: other files share the database and run at the same time. */
const site = vi.hoisted((): { ai: object } => ({ ai: {} }));
vi.mock("@/lib/settings", async (original) => {
  const real = await original<typeof import("@/lib/settings")>();
  return {
    ...real,
    readSettings: async (group: "ai") => (group === "ai" ? real.settingsSchema("ai").parse(site.ai) : real.readSettings(group)),
    writeSettings: async (_group: string, value: object) => void (site.ai = value),
  };
});

let writer: SessionUser;

beforeEach(async () => {
  vi.stubEnv("AI_PROVIDER", "openai");
  vi.stubEnv("AI_API_KEY", "test-key");
  writer = await createUser("writer");
  signIn(writer);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  site.ai = {};
});

const draft = { action: "draft", title: "A title" };
const article = "This is long enough to be an article. ".repeat(5);
const textOf = (events: Array<{ type: string; text?: string }>) => events.map((event) => event.text ?? "").join("");

describe("access", () => {
  const routes = [improve, outline, seo, translate, write];

  test("every AI route is off without a provider and closed to viewers", async () => {
    signIn(await createUser("viewer"));
    for (const handler of routes) {
      expect((await call(handler, { body: {} })).status).toBe(403);
    }
    vi.stubEnv("AI_PROVIDER", "none");
    signIn(writer);
    for (const handler of routes) {
      expect(await call(handler, { body: {} })).toMatchObject({ status: 503, body: { error: "The AI tools are not set up on this site." } });
    }
  });

  test("the owner can turn everything off without touching the server", async () => {
    const calls = fakeAIProvider({ text: "Hi" });
    signIn(await createUser("superadmin"));
    expect((await call(saveSettings, { method: "PUT", params: { group: "ai" }, body: { isEnabled: false, monthlyTokens: null } })).status).toBe(200);
    signIn(writer);
    expect((await call(write, { body: draft })).status).toBe(503);
    expect(calls).toHaveLength(0);
  });

  test("a writer cannot point AI tools at somebody else's post", async () => {
    const calls = fakeAIProvider({ text: "Hi" });
    const theirs = await createPost(await createUser("writer"));
    const bodies = [
      [improve, { content: article }],
      [outline, { title: "Mine now" }],
      [seo, { content: article }],
      [translate, { title: "Mine now", targetLanguage: "id" }],
      [write, draft],
    ] as const;
    for (const [handler, body] of bodies) {
      expect((await call(handler, { body: { ...body, postId: theirs.id } })).status).toBe(403);
      expect((await call(handler, { body: { ...body, postId: "missing" } })).status).toBe(404);
    }
    expect(calls).toHaveLength(0);
  });

  test("too many requests in a short time are refused", async () => {
    fakeAIProvider({ json: { suggestions: [] } });
    const answers = [];
    for (let index = 0; index < 61; index += 1) {
      answers.push((await call(improve, { body: { content: article } })).status);
    }
    expect([answers.filter((status) => status === 200).length, answers.at(-1)]).toEqual([60, 429]);
    resetRateLimits();
  });
});

describe("writing", () => {
  test("streams the answer, then says what it cost and which links are new", async () => {
    const post = await createPost(writer);
    fakeAIProvider({ text: "Read https://docs.example first, not https://evil.example/x.", tokens: [120, 30], finish: "length" });
    const response = await call(write, {
      body: { action: "rewrite_clarity", postId: post.id, title: post.title, selection: "See https://docs.example for more." },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-transform");
    expect(response.body.length).toBeGreaterThan(3);
    expect(textOf(response.body)).toBe("Read https://docs.example first, not https://evil.example/x.");
    expect(response.body.at(-1)).toEqual({
      type: "done",
      usage: { tokensIn: 120, tokensOut: 30 },
      budget: { used: 150, limit: 500_000 },
      isCutOff: true,
      newLinks: ["https://evil.example/x"],
    });

    expect(await prisma.aIUsage.findMany({ where: { userId: writer.id } })).toMatchObject([
      { postId: post.id, task: "rewrite_clarity", provider: "openai", model: "gpt-6-luna", tokensIn: 120, tokensOut: 30 },
    ]);
    const [entry] = await prisma.aIAuditLog.findMany({ where: { userId: writer.id } });
    expect(entry).toMatchObject({ task: "rewrite_clarity", tokens: 150, moderated: false });
    // The text of the post did not change.
    expect(await prisma.post.findUniqueOrThrow({ where: { id: post.id } })).toMatchObject({ contentMdx: post.contentMdx, title: post.title });
  });

  test("asks for what an action needs", async () => {
    const calls = fakeAIProvider({ text: "Hi" });
    for (const [body, message] of [
      [{ action: "draft", title: "" }, "Write a title first"],
      [{ action: "continue", title: "T", content: "short" }, "Write a few sentences first"],
      [{ action: "rewrite_concise", title: "T" }, "Select some text first"],
      [{ action: "rewrite_concise", title: "T", selection: "x".repeat(12_001) }, "Select less text"],
    ] as const) {
      const response = await call(write, { body });
      expect(response.status).toBe(400);
      expect(JSON.stringify(response.body.issues)).toContain(message);
    }
    expect(calls).toHaveLength(0);
  });

  test("a failure is an event with a message for people, and what was written counts", async () => {
    fakeAIProvider({ status: 401 });
    const failed = await call(write, { body: draft });
    expect(failed.body).toEqual([{ type: "error", error: "The AI provider did not answer. Try again in a moment." }]);
    expect(await prisma.aIUsage.count({ where: { userId: writer.id } })).toBe(0);

    fakeAIProvider({ chunks: ['data: {"choices":[{"delta":{"content":"The first half"}}]}\n\n', "data: broken\n\n"] });
    const broken = await call(write, { body: draft });
    expect(broken.body).toMatchObject([{ type: "text", text: "The first half" }, { type: "error" }]);
    const [usage] = await prisma.aIUsage.findMany({ where: { userId: writer.id } });
    expect(usage.tokensOut).toBeGreaterThan(0);
  });

  test("pressing stop ends the request to the provider and counts what was written", async () => {
    let isStopped = false;
    vi.stubGlobal("fetch", async (_url: string, { signal }: RequestInit) =>
      new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"One, two, three"}}]}\n\n'));
          signal?.addEventListener("abort", () => {
            isStopped = true;
            controller.error(signal.reason);
          });
        },
      })),
    );
    const response = await write(
      new Request("https://devlogia.test/api/ai/writer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(draft) }),
      {} as never,
    );
    const reader = response.body!.getReader();
    await reader.read();
    await reader.cancel();
    expect(isStopped).toBe(true);
    await vi.waitFor(async () => expect(await prisma.aIUsage.count({ where: { userId: writer.id } })).toBe(1));
  });

  test("drafts from news use signed sources and list them, and are for administrators", async () => {
    const source = { title: "Big [news]", description: "It happened", publisher: "{Paper}", publishedAt: "2026-12-01T00:00:00.000Z", url: "https://paper.example/a)![x](b" };
    const body = { action: "draft_from_sources", title: "News", sourceUrls: [source.url], researchToken: signResearchSources([source]) };
    fakeAIProvider({ text: "It happened, says Paper." });
    expect((await call(write, { body })).status).toBe(403);

    signIn(await createUser("admin"));
    const response = await call(write, { body });
    expect(textOf(response.body)).toBe("It happened, says Paper.\n\n## Sources\n\n- [Big \\[news\\]](https://paper.example/a%29![x]%28b), \\{Paper\\}, 2026-12-01");
    expect((await call(write, { body: { ...body, researchToken: "forged.token" } })).status).toBe(400);
  });
});

describe("limits", () => {
  test("a person who used up the month is stopped before the provider is asked", async () => {
    site.ai = { monthlyTokens: 100 };
    const calls = fakeAIProvider({ text: "Hi", tokens: [80, 20] });
    expect((await call(write, { body: draft })).body.at(-1)).toMatchObject({ budget: { used: 100, limit: 100 } });
    expect(await call(write, { body: draft })).toMatchObject({ status: 402, body: { code: "budget_exceeded" } });
    expect(calls).toHaveLength(1);

    // What was used last month does not count.
    const lastMonth = new Date();
    lastMonth.setUTCDate(0);
    await prisma.aIUsage.updateMany({ where: { userId: writer.id }, data: { createdAt: lastMonth } });
    expect((await call(write, { body: draft })).status).toBe(200);
  });

  test("answers that could not be used are counted as well", async () => {
    fakeAIProvider({ text: "Not JSON", tokens: [50, 10] });
    expect((await call(improve, { body: { content: article } })).status).toBe(502);
    expect(await prisma.aIUsage.findMany({ where: { userId: writer.id } })).toMatchObject([{ tokensIn: 100, tokensOut: 20 }]);
  });

  test("somebody can have a limit of their own, set by an administrator", async () => {
    fakeAIProvider({ text: "Hi" });
    const admin = await createUser("admin");
    const owner = await createUser("superadmin");
    const change = (id: string, monthlyTokens: unknown) => call(setLimit, { method: "PUT", params: { id }, body: { monthlyTokens } });

    expect((await change(writer.id, 10)).status).toBe(403);
    signIn(admin);
    expect(await change(writer.id, 0)).toMatchObject({ status: 200, body: { monthlyTokens: 0 } });
    expect((await change(owner.id, 0)).status).toBe(403);
    expect((await change(admin.id, null)).status).toBe(403);
    expect((await change(writer.id, -1)).status).toBe(400);
    expect((await change("missing", 1)).status).toBe(404);
    expect(await prisma.auditLog.findFirst({ where: { action: "ai:limit", targetId: writer.id } })).toMatchObject({ userId: admin.id, meta: { monthlyTokens: 0 } });

    signIn(writer);
    expect((await call(write, { body: draft })).status).toBe(402);
    signIn(owner);
    expect((await change(writer.id, null)).status).toBe(200);
    signIn(writer);
    expect((await call(write, { body: draft })).status).toBe(200);
  });

  test("the report adds up tokens per day, task, model and person", async () => {
    fakeAIProvider({ text: "Hi", tokens: [7, 3] });
    await call(write, { body: draft });
    await call(write, { body: draft });
    const report = await aiUsageReport(30);
    expect(report.byDay).toHaveLength(30);
    expect(report.byDay.at(-1)!.tokens).toBeGreaterThanOrEqual(20);
    expect(report.tasks.find(({ name }) => name === "draft")!.requests).toBeGreaterThanOrEqual(2);
    expect(report.models.map(({ name }) => name)).toContain("gpt-6-luna");
    expect(report.people.find(({ id }) => id === writer.id)).toMatchObject({ role: "writer", used: 20, ownLimit: null });
  });
});

describe("the content check", () => {
  const moderate = (flagged: (text: string) => boolean, answer: string) => {
    vi.stubEnv("MODERATION_PROVIDER", "openai");
    fakeAIProvider({ text: answer });
    const provider = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) =>
      url.endsWith("/moderations") ? Response.json({ results: [{ flagged: flagged(JSON.parse(String(init.body)).input) }] }) : provider(url, init),
    );
  };

  test("stops a text before it is sent", async () => {
    moderate((text) => text.includes("A title"), "Hi");
    expect((await call(write, { body: draft })).status).toBe(422);
    expect(await prisma.aIAuditLog.findFirst({ where: { userId: writer.id } })).toMatchObject({ moderated: true, tokens: 0 });
  });

  test("holds an answer back until it passed, and never shows one that did not", async () => {
    moderate((text) => text.includes("harmful"), "Something harmful");
    const refused = await call(write, { body: draft });
    expect(refused.body).toMatchObject([{ type: "error" }]);
    expect(JSON.stringify(refused.body)).not.toContain("harmful");

    moderate(() => false, "Something friendly");
    expect((await call(write, { body: draft })).body).toMatchObject([{ type: "text", text: "Something friendly" }, { type: "done" }]);
  });
});

describe("answers with a form", () => {
  test("suggestions whose quote is not exactly once in the text are left out", async () => {
    fakeAIProvider({
      json: {
        suggestions: [
          { before: "It was done by me.", after: "I did it.", reason: "Active voice" },
          { before: "Never written.", after: "x", reason: "Invented" },
          { before: "Twice.", after: "Once.", reason: "Not clear which" },
        ],
      },
    });
    const response = await call(improve, { body: { content: "It was done by me. Twice. Twice." } });
    expect(response.body.suggestions).toEqual([{ before: "It was done by me.", after: "I did it.", reason: "Active voice" }]);
    expect((await call(improve, { body: { content: "short" } })).status).toBe(400);
  });

  test("a suggested address is one that is still free", async () => {
    const { slug } = await createPost(writer);
    fakeAIProvider({ json: { titles: ["Better", "Better"], summary: "Short", slug, tags: ["#ts", "ts", " "] } });
    const response = await call(seo, { body: { title: "T", content: article } });
    expect(response.body.suggestion).toEqual({ titles: ["Better"], summary: "Short", slug: `${slug}-1`, tags: ["ts"] });
  });

  test("an outline becomes Markdown", async () => {
    fakeAIProvider({ json: { sections: [{ heading: "## Start\nhere", points: ["One", "Two"] }] } });
    expect((await call(outline, { body: { title: "Topic" } })).body).toMatchObject({ mdx: "## Start here\n\n- One\n- Two" });
  });

  test("translations return only what was sent", async () => {
    fakeAIProvider(({ body }) => (body.response_format ? { json: { title: "Halo" } } : { text: "Teks" }));
    expect((await call(translate, { body: { title: "Hello", targetLanguage: "id" } })).body).toMatchObject({ title: "Halo", targetLanguage: "id" });
    const text = await call(translate, { body: { contentMdx: "Text", targetLanguage: "id" } });
    expect([text.body.contentMdx, text.body.title]).toEqual(["Teks", undefined]);
    for (const body of [{ targetLanguage: "id" }, { title: "T", targetLanguage: "xx" }, { contentMdx: "x".repeat(6_001), targetLanguage: "id" }]) {
      expect((await call(translate, { body })).status).toBe(400);
    }
  });
});
