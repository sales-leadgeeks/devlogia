import { createHmac } from "node:crypto";

import { afterEach, describe, expect, test, vi } from "vitest";

import { GET as listBookmarks, POST as toggleBookmark } from "@/app/api/bookmarks/route";
import { GET as listComments, POST as addComment } from "@/app/api/posts/[id]/comments/route";
import { GET as getReactions, POST as react } from "@/app/api/posts/[id]/reactions/route";
import { GET as search } from "@/app/api/posts/search/route";
import { GET as listPosts } from "@/app/api/posts/route";
import { POST as subscribe } from "@/app/api/subscribe/route";
import { POST as track } from "@/app/api/telemetry/route";
import { GET as narration } from "@/app/api/tts/route";
import { POST as revalidate } from "@/app/api/webhooks/revalidate/route";

import { createComment, createPost, createUser, prisma, unique } from "./helpers/fixtures";
import { cacheCalls } from "./helpers/next";
import { call } from "./helpers/request";
import { signIn } from "./helpers/session";

const published = async (data = {}) =>
  createPost(await createUser("writer"), { status: "PUBLISHED", publishedAt: new Date(Date.now() - 1000), ...data });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("comments", () => {
  const comment = { authorName: "Ann", authorEmail: "Ann@Example.com", content: "Hello" };

  test("accepts a comment for review and never shows the email address", async () => {
    const post = await published();
    const created = await call(addComment, { params: { id: post.id }, body: comment });
    expect(created.status).toBe(202);
    expect(JSON.stringify(created.body)).not.toMatch(/example\.com/i);
    await prisma.comment.updateMany({ where: { postId: post.id }, data: { status: "APPROVED" } });
    const listed = await call(listComments, { params: { id: post.id } });
    expect(listed.body.comments).toHaveLength(1);
    expect(JSON.stringify(listed.body)).not.toMatch(/example\.com/i);
  });

  test("rejects unpublished posts, foreign parents and oversized input", async () => {
    const draft = await createPost(await createUser("writer"));
    expect((await call(addComment, { params: { id: draft.id }, body: comment })).status).toBe(404);

    const post = await published();
    const elsewhere = await createComment((await published()).id);
    const reply = await call(addComment, { params: { id: post.id }, body: { ...comment, parentId: elsewhere.id } });
    expect(reply.status).toBe(400);
    const long = await call(addComment, { params: { id: post.id }, body: { ...comment, content: "x".repeat(5001) } });
    expect(long).toMatchObject({ status: 400, body: { issues: [{ path: "content" }] } });
  });

  test("slows down a flood", async () => {
    const post = await published();
    const statuses = [];
    for (let index = 0; index < 6; index += 1) {
      statuses.push((await call(addComment, { params: { id: post.id }, body: comment })).status);
    }
    expect(statuses).toEqual([202, 202, 202, 202, 202, 429]);
  });
});

describe("reactions", () => {
  test("counts known reactions and rejects the rest", async () => {
    const { id } = await published();
    await call(react, { params: { id }, body: { type: "fire", amount: 3 } });
    const second = await call(react, { params: { id }, body: { type: "fire" } });
    expect(second.body.reactions).toEqual({ clap: 0, heart: 0, fire: 4, rocket: 0, thinking: 0 });
    expect((await call(getReactions, { params: { id } })).body).toEqual(second.body);

    expect((await call(react, { params: { id }, body: { type: "nope" } })).status).toBe(400);
    expect((await call(react, { params: { id }, body: { amount: 1000 } })).status).toBe(400);
    expect((await call(react, { params: { id: "missing" }, body: {} })).status).toBe(404);
  });
});

describe("bookmarks", () => {
  test("toggles for a signed-in reader and never exposes unpublished posts", async () => {
    const reader = await createUser("viewer");
    const post = await published();
    const draft = await createPost(await createUser("writer"));
    signIn(reader);

    expect((await call(toggleBookmark, { body: { postId: post.id } })).body).toEqual({ bookmarked: true });
    expect((await call(listBookmarks)).body.bookmarks).toHaveLength(1);
    expect((await call(toggleBookmark, { body: { postId: draft.id } })).status).toBe(404);

    await prisma.post.update({ where: { id: post.id }, data: { status: "DRAFT" } });
    expect((await call(listBookmarks)).body.bookmarks).toHaveLength(0);
    expect((await call(toggleBookmark, { body: { postId: post.id } })).body).toEqual({ bookmarked: false });
  });

  test("tells guests to keep their own list", async () => {
    expect((await call(toggleBookmark, { body: { postId: "anything" } })).body).toEqual({ bookmarked: true, guest: true });
    expect((await call(listBookmarks)).body).toEqual({ bookmarks: [] });
    expect((await call(toggleBookmark, { body: {} })).status).toBe(400);
  });
});

describe("telemetry", () => {
  test("stores known events and rejects arbitrary data", async () => {
    const page = unique("/blog");
    expect((await call(track, { body: { event: "page-view", payload: { page } } })).status).toBe(202);
    expect((await call(track, { body: { event: "user:delete", payload: {} } })).status).toBe(400);
    expect((await call(track, { body: { event: "page-view", payload: { nested: { a: 1 } } } })).status).toBe(400);
    expect((await call(track, { body: { event: "feedback", payload: { m: "x".repeat(9000) } } })).status).toBe(413);
  });
});

describe("reading", () => {
  test("search, list and narration return published posts only", async () => {
    const word = unique("needle").replaceAll("-", "");
    const post = await published({ title: `About ${word}` });
    const draft = await createPost(await createUser("writer"), { title: `Draft ${word}` });

    expect((await call(search, { path: `/api/posts/search?q=${word}` })).body.results.map((r: { id: string }) => r.id)).toEqual([post.id]);
    const ids = (await call(listPosts)).body.posts.map((entry: { id: string }) => entry.id);
    expect(ids).toContain(post.id);
    expect(ids).not.toContain(draft.id);

    expect((await call(narration, { path: `/api/tts?slug=${post.slug}` })).status).toBe(200);
    expect((await call(narration, { path: `/api/tts?slug=${draft.slug}` })).status).toBe(404);
    expect((await call(narration)).status).toBe(400);
  });

  test("the post list answers 304 when nothing changed", async () => {
    await published();
    // Other test files add posts at the same time, so one try may see a change.
    await vi.waitFor(async () => {
      const first = await call(listPosts);
      const again = await call(listPosts, { headers: { "If-None-Match": first.headers.get("etag")! } });
      expect(again.status).toBe(304);
    });
  });
});

describe("newsletter", () => {
  test("degrades cleanly without a provider", async () => {
    vi.stubEnv("NEWSLETTER_PROVIDER", "");
    expect((await call(subscribe, { body: { email: "a@example.com" } })).status).toBe(503);
    expect((await call(subscribe, { body: { email: "not an email" } })).status).toBe(400);
  });

  test("does not reveal existing subscribers or provider errors", async () => {
    vi.stubEnv("NEWSLETTER_PROVIDER", "buttondown");
    vi.stubEnv("BUTTONDOWN_API_KEY", "key");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("already subscribed", { status: 409 })));
    expect((await call(subscribe, { body: { email: "a@example.com" } })).body).toEqual({ ok: true });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("key abc is invalid", { status: 401 })));
    const failed = await call(subscribe, { body: { email: "a@example.com" } });
    expect(failed.status).toBe(502);
    expect(JSON.stringify(failed.body)).not.toContain("abc");
  });
});

describe("revalidation webhook", () => {
  const sign = (body: string) => ({ "x-devlogia-signature": createHmac("sha256", "hook-secret").update(body).digest("hex") });

  test("needs a valid signature over the exact body", async () => {
    vi.stubEnv("WEBHOOKS_SIGNING_SECRET", "hook-secret");
    const body = JSON.stringify({ slug: "my-post" });

    expect((await call(revalidate, { body })).status).toBe(401);
    expect((await call(revalidate, { body: `${body} `, headers: sign(body) })).status).toBe(401);
    expect(cacheCalls).toEqual([]);
    expect((await call(revalidate, { body, headers: sign(body) })).body).toEqual({ revalidated: true });
    expect(cacheCalls).toContain("/blog/my-post");

    expect((await call(revalidate, { body: "{oops", headers: sign("{oops") })).status).toBe(400);
    const traversal = JSON.stringify({ slug: "../admin" });
    expect((await call(revalidate, { body: traversal, headers: sign(traversal) })).status).toBe(400);
  });
});
