import type { PostStatus } from "@prisma/client";
import { describe, expect, test } from "vitest";

import { POST } from "@/app/api/admin/posts/bulk/route";

import { auditActions, createPost, createUser, prisma } from "./helpers/fixtures";
import { cacheCalls } from "./helpers/next";
import { call } from "./helpers/request";
import { signIn } from "./helpers/session";

const bulk = (body: object) => call(POST, { body });
const live = { status: "PUBLISHED" as PostStatus, publishedAt: new Date(Date.now() - 60_000) };
const statuses = async (ids: string[]) =>
  (await prisma.post.findMany({ where: { id: { in: ids } } })).map((post) => post.status);

describe("/api/admin/posts/bulk", () => {
  test("POST publishes multiple posts, each with its own side effects", async () => {
    const writer = await createUser("writer");
    const posts = [await createPost(writer, { status: "APPROVED" }), await createPost(writer, { status: "APPROVED" })];
    const postIds = posts.map((post) => post.id);
    signIn(await createUser("editor"));

    const response = await bulk({ action: "publish", postIds });
    expect(response).toMatchObject({ status: 200, body: { success: true, count: 2 } });
    expect(await statuses(postIds)).toEqual(["PUBLISHED", "PUBLISHED"]);
    for (const post of posts) {
      expect(await auditActions(post.id)).toEqual(["post:publish"]);
      expect(await prisma.postRevision.count({ where: { postId: post.id, reason: "publish" } })).toBe(1);
      expect(cacheCalls).toContain(`/en/blog/${post.slug}`);
    }
  });

  test("POST deletes multiple posts", async () => {
    const writer = await createUser("writer");
    const postIds = [(await createPost(writer)).id, (await createPost(writer, live)).id];
    signIn(await createUser("editor"));
    expect(await bulk({ action: "delete", postIds })).toMatchObject({ status: 200, body: { count: 2 } });
    expect(await statuses(postIds)).toEqual([]);
  });

  test("a writer can neither publish nor touch other people's posts", async () => {
    const writer = await createUser("writer");
    const mine = await createPost(writer);
    const theirs = await createPost(await createUser("writer"), live);
    signIn(writer);

    const postIds = [mine.id, theirs.id];
    for (const action of ["publish", "unpublish", "draft"]) {
      expect(await bulk({ action, postIds })).toMatchObject({ status: 409, body: { success: false, count: 0 } });
    }
    expect((await statuses(postIds)).sort()).toEqual(["DRAFT", "PUBLISHED"]);

    const deleted = await bulk({ action: "delete", postIds });
    expect(deleted.body.results).toEqual([
      { id: mine.id, ok: true, status: null },
      { id: theirs.id, ok: false, error: "Forbidden" },
    ]);
  });

  test("reports each refusal and still handles the rest", async () => {
    const writer = await createUser("writer");
    const [approved, draft] = [await createPost(writer, { status: "APPROVED" }), await createPost(writer)];
    signIn(await createUser("editor"));

    const { status, body } = await bulk({ action: "publish", postIds: [approved.id, draft.id, "missing"], override: true });
    expect(status).toBe(200);
    expect(body).toMatchObject({ success: false, count: 1 });
    expect(body.results.map((result: { ok: boolean }) => result.ok)).toEqual([true, false, false]);
    expect(body.results[1].error).toMatch(/approved before/);
  });

  test("an administrator can override the review for a selection", async () => {
    const post = await createPost(await createUser("writer"));
    signIn(await createUser("admin"));
    expect((await bulk({ action: "publish", postIds: [post.id] })).body.results[0].error).toMatch(/Confirm the override/);
    expect((await bulk({ action: "publish", postIds: [post.id], override: true })).body.count).toBe(1);
  });

  test("moves live posts and posts in review back to draft", async () => {
    const writer = await createUser("writer");
    const postIds = [(await createPost(writer, live)).id, (await createPost(writer, { status: "IN_REVIEW" })).id];
    signIn(await createUser("editor"));
    expect((await bulk({ action: "draft", postIds })).body.count).toBe(2);
    expect(await statuses(postIds)).toEqual(["DRAFT", "DRAFT"]);
  });

  test("a writer can take their own post out of review", async () => {
    const writer = await createUser("writer");
    const post = await createPost(writer, { status: "IN_REVIEW" });
    signIn(writer);
    expect((await bulk({ action: "draft", postIds: [post.id] })).body.count).toBe(1);
  });

  test("validates the request", async () => {
    expect((await bulk({ action: "delete", postIds: ["x"] })).status).toBe(401);
    signIn(await createUser("editor"));
    expect((await bulk({ action: "delete", postIds: [] })).body.error).toMatch(/Select at least one post/);
    expect((await bulk({ action: "explode", postIds: ["x"] })).status).toBe(400);
    expect((await bulk({ action: "delete", postIds: Array.from({ length: 101 }, (_, i) => `p${i}`) })).status).toBe(400);
  });
});
