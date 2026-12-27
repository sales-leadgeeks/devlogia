import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { POST } from "@/app/api/admin/posts/[id]/ai-review/route";

import { fakeAIProvider } from "../helpers/ai-provider";
import { createPost, createUser, prisma } from "./helpers/fixtures";
import { call } from "./helpers/request";
import { signIn, signOut } from "./helpers/session";

beforeEach(() => {
  vi.stubEnv("AI_PROVIDER", "openai");
  vi.stubEnv("AI_API_KEY", "test-key");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const review = (id: string) => call(POST, { method: "POST", params: { id } });

test("only administrators get a review, and only when a provider is configured", async () => {
  const calls = fakeAIProvider({ text: "Fine" });
  const { id } = await createPost(await createUser("writer"));
  signOut();
  expect((await review(id)).status).toBe(401);
  signIn(await createUser("editor"));
  expect((await review(id)).status).toBe(403);
  signIn(await createUser("admin"));
  expect((await review("missing")).status).toBe(404);
  vi.stubEnv("AI_PROVIDER", "none");
  expect((await review(id)).status).toBe(503);
  expect(calls).toHaveLength(0);
});

test("reviews the stored text without changing it or its status", async () => {
  const calls = fakeAIProvider({ text: "## Summary\nStrong draft." });
  const post = await createPost(await createUser("writer"), { contentMdx: "Use idempotent workers.", status: "IN_REVIEW" });
  const admin = await createUser("admin");
  signIn(admin);

  expect(await review(post.id)).toMatchObject({ status: 200, body: { review: "## Summary\nStrong draft.", advisory: true, budget: { used: 15 } } });
  expect(calls[0].body.messages[1].content).toContain("Use idempotent workers.");
  expect(await prisma.post.findUniqueOrThrow({ where: { id: post.id } })).toMatchObject({ status: "IN_REVIEW", updatedAt: post.updatedAt });
  expect(await prisma.aIUsage.findMany({ where: { postId: post.id } })).toMatchObject([{ userId: admin.id, task: "editorial_review" }]);
});

test("there has to be a text", async () => {
  const post = await createPost(await createUser("writer"), { contentMdx: " " });
  signIn(await createUser("admin"));
  expect((await review(post.id)).status).toBe(400);
});
