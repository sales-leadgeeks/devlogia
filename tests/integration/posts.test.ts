import type { PostStatus } from "@prisma/client";
import { describe, expect, it, test } from "vitest";

import { DELETE, GET, PATCH } from "@/app/api/admin/posts/[id]/route";
import { POST as mintPreview } from "@/app/api/admin/posts/[id]/preview-token/route";
import { POST as review } from "@/app/api/admin/posts/[id]/review/route";
import { GET as listPosts, POST as createPostRoute } from "@/app/api/admin/posts/route";
import type { SessionUser } from "@/lib/api/handler";
import type { Role } from "@/lib/rbac";

import { auditActions, createPost, createUser, prisma, unique } from "./helpers/fixtures";
import { cacheCalls } from "./helpers/next";
import { call } from "./helpers/request";
import { signIn } from "./helpers/session";

type Post = Awaited<ReturnType<typeof createPost>>;

const save = (post: Post, changes: object = {}) =>
  call(PATCH, {
    method: "PATCH",
    params: { id: post.id },
    body: {
      title: post.title,
      slug: post.slug,
      contentMdx: post.contentMdx,
      expectedUpdatedAt: post.updatedAt.toISOString(),
      ...changes,
    },
  });
const step = (post: { id: string }, body: object) => call(review, { params: { id: post.id }, body });
const reload = (post: { id: string }) => prisma.post.findUniqueOrThrow({ where: { id: post.id } });
const eventsFor = async (post: { id: string }) =>
  (await prisma.outboxEvent.findMany({ orderBy: [{ createdAt: "asc" }, { id: "asc" }] }))
    .filter((event) => (event.payload as { id: string }).id === post.id)
    .map((event) => event.eventType);

async function postIn(status: PostStatus, author: { id: string }) {
  const publishedAt =
    status === "PUBLISHED" ? new Date(Date.now() - 60_000) : status === "SCHEDULED" ? new Date(Date.now() + 86_400_000) : null;
  return createPost(author, { status, publishedAt });
}

describe("conflicts", () => {
  it("rejects a stale autosave instead of overwriting another tab's edit", async () => {
    const post = await createPost(await createUser("writer"));
    signIn(await createUser("editor"));
    expect((await save(post, { title: "First tab" })).status).toBe(200);

    const stale = await save(post, { title: "Second tab", revisionReason: "autosave" });
    expect(stale.status).toBe(409);
    expect(stale.body.error).toMatch(/changed/i);
    expect(stale.body.post).toMatchObject({ id: post.id, title: "First tab" });
    expect((await reload(post)).title).toBe("First tab");
  });

  it("lets exactly one of two simultaneous saves win", async () => {
    const post = await createPost(await createUser("writer"));
    signIn(await createUser("editor"));
    const results = await Promise.all(["One", "Two"].map((name) => save(post, { title: `Version ${name}` })));
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    expect(await prisma.postRevision.count({ where: { postId: post.id } })).toBe(1);
  });

  it("does not accept a save that skips the check", async () => {
    const post = await createPost(await createUser("writer"));
    signIn(await createUser("editor"));
    const response = await save(post, { expectedUpdatedAt: undefined });
    expect(response).toMatchObject({ status: 400, body: { issues: [{ path: "expectedUpdatedAt" }] } });
  });
});

describe("webhooks", () => {
  it("say what changed about something that readers can see, with the address it had before", async () => {
    const post = await postIn("PUBLISHED", await createUser("writer"));
    signIn(await createUser("editor"));
    const renamed = await save(post, { title: "Better title" });
    expect(renamed.status).toBe(200);
    const moved = await save({ ...post, updatedAt: new Date(renamed.body.post.updatedAt) }, { title: "Better title", slug: `${post.slug}-new` });
    expect(moved.status).toBe(200);
    const events = (await prisma.outboxEvent.findMany({ where: { eventType: "post.updated" }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }))
      .map(({ payload }) => payload as Record<string, unknown>)
      .filter(({ id }) => id === post.id);
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ title: "Better title", slug: post.slug, status: "PUBLISHED" });
    expect(events[0]).not.toHaveProperty("previousUrl");
    expect(events[1]).toMatchObject({ slug: `${post.slug}-new`, previousUrl: expect.stringMatching(new RegExp(`/blog/${post.slug}$`)) });
  });

  it("keep quiet about drafts", async () => {
    const post = await postIn("DRAFT", await createUser("writer"));
    signIn(await createUser("editor"));
    expect((await save(post, { title: "Another title" })).status).toBe(200);
    expect(await eventsFor(post)).toEqual([]);
  });
});

describe("permissions", () => {
  it("returns forbidden when a writer attempts to publish instead of silently downgrading to draft", async () => {
    const writer = await createUser("writer");
    const post = await createPost(writer);
    signIn(writer);

    const response = await save(post, { status: "PUBLISHED", override: true });
    expect(response).toMatchObject({ status: 403, body: { error: "You are not allowed to publish this post" } });
    expect((await reload(post)).status).toBe("DRAFT");
  });

  it("keeps writers away from other people's posts", async () => {
    const post = await createPost(await createUser("writer"));
    signIn(await createUser("writer"));
    expect((await call(GET, { params: { id: post.id } })).status).toBe(403);
    expect((await save(post)).status).toBe(403);
    expect((await call(DELETE, { method: "DELETE", params: { id: post.id } })).status).toBe(403);
    expect((await call(mintPreview, { method: "POST", params: { id: post.id } })).status).toBe(403);
    expect((await step(post, { action: "submit" })).status).toBe(403);
    expect((await call(listPosts)).body.posts).toEqual([]);
  });

  it("does not let a writer unpublish, rewrite or delete their live post", async () => {
    const writer = await createUser("writer");
    signIn(writer);
    for (const status of ["PUBLISHED", "SCHEDULED"] as const) {
      const post = await postIn(status, writer);
      expect((await save(post, { status: "DRAFT" })).status).toBe(403);
      expect((await call(DELETE, { method: "DELETE", params: { id: post.id } })).status).toBe(403);
      expect((await reload(post)).status).toBe(status);
    }
    const live = await postIn("PUBLISHED", writer);
    expect((await save(live, { title: "Changed after review" })).body.error).toMatch(/live/);
    expect((await reload(live)).title).toBe(live.title);
  });

  it("answers 401, 403 and 404 in the right places", async () => {
    const post = await createPost(await createUser("writer"));
    expect((await save(post)).status).toBe(401);
    expect((await call(createPostRoute, { body: {} })).status).toBe(401);
    signIn(await createUser("viewer"));
    expect((await call(GET, { params: { id: post.id } })).status).toBe(200);
    expect((await save(post)).status).toBe(403);
    expect((await call(createPostRoute, { body: {} })).status).toBe(403);
    signIn(await createUser("editor"));
    expect((await call(GET, { params: { id: "missing" } })).status).toBe(404);
    expect((await save({ ...post, id: "missing" })).status).toBe(404);
    expect((await step({ id: "missing" }, { action: "submit" })).status).toBe(404);
  });
});

describe("editorial workflow", () => {
  test("a draft becomes public only after someone else approved it", async () => {
    const writer = await createUser("writer");
    const editor = await createUser("editor");
    const post = await createPost(writer);

    signIn(writer);
    expect((await step(post, { action: "submit" })).body).toMatchObject({ post: { status: "IN_REVIEW" } });
    signIn(editor);
    expect((await step(post, { action: "publish" })).body.error).toMatch(/approved before/);
    const changes = await step(post, { action: "request_changes", feedback: "Add sources" });
    expect(changes.body.post.status).toBe("CHANGES_REQUESTED");

    signIn(writer);
    const edited = await save(await reload(post), { contentMdx: "Now with sources" });
    expect(edited.body.post.status).toBe("CHANGES_REQUESTED");
    await step(post, { action: "submit" });

    signIn(editor);
    const { updatedAt } = await reload(post);
    expect((await step(post, { action: "approve" })).body.issues[0].path).toBe("expectedUpdatedAt");
    expect((await step(post, { action: "approve", expectedUpdatedAt: updatedAt })).body.post.status).toBe("APPROVED");
    const published = await step(post, { action: "publish" });
    expect(published.body.post).toMatchObject({ status: "PUBLISHED", author: { id: writer.id } });

    expect(await auditActions(post.id)).toEqual([
      "post:submit",
      "post:request_changes",
      "post:update",
      "post:submit",
      "post:approve",
      "post:publish",
    ]);
    const feedback = await prisma.auditLog.findFirstOrThrow({ where: { targetId: post.id, action: "post:request_changes" } });
    expect(feedback.meta).toMatchObject({ feedback: "Add sources" });
  });

  test("an approval covers the version that was read, not a later one", async () => {
    const writer = await createUser("writer");
    const post = await postIn("IN_REVIEW", writer);
    signIn(writer);
    await save(post, { contentMdx: "Swapped while under review" });

    signIn(await createUser("editor"));
    const response = await step(post, { action: "approve", expectedUpdatedAt: post.updatedAt });
    expect(response.status).toBe(409);
    expect((await reload(post)).status).toBe("IN_REVIEW");
  });

  test("nobody approves their own post", async () => {
    for (const role of ["editor", "admin"] as Role[]) {
      const author = await createUser(role);
      const post = await postIn("IN_REVIEW", author);
      signIn(author);
      expect((await step(post, { action: "approve", expectedUpdatedAt: post.updatedAt })).status).toBe(403);
    }
  });

  test("editing an approved post sends it back to review", async () => {
    const writer = await createUser("writer");
    for (const status of ["APPROVED", "SCHEDULED"] as const) {
      const post = await postIn(status, writer);
      signIn(status === "APPROVED" ? writer : await createUser("editor"));
      expect((await save(post, { title: "Changed" })).body.post.status).toBe("IN_REVIEW");
      expect(await auditActions(post.id)).toEqual(["post:update", "post:reopen_review"]);
    }
  });

  test("new content cannot ride along with an old approval", async () => {
    const post = await postIn("APPROVED", await createUser("writer"));
    signIn(await createUser("editor"));
    const response = await save(post, { contentMdx: "Unreviewed", action: "publish" });
    expect(response.status).toBe(409);
    expect(await reload(post)).toMatchObject({ status: "APPROVED", contentMdx: post.contentMdx });
  });

  test("an administrator can publish without a review, on purpose and on record", async () => {
    const admin = await createUser("admin");
    const post = await createPost(admin);
    signIn(admin);

    const asked = await save(post, { status: "PUBLISHED" });
    expect(asked).toMatchObject({ status: 409, body: { overrideRequired: true } });
    const response = await save(post, { status: "PUBLISHED", override: true, feedback: "Breaking news" });
    expect(response.body.post.status).toBe("PUBLISHED");

    const entry = await prisma.auditLog.findFirstOrThrow({ where: { targetId: post.id, action: "post:publish" } });
    expect(entry).toMatchObject({ userId: admin.id, meta: { override: true, from: "DRAFT", feedback: "Breaking news" } });
  });
});

describe("side effects", () => {
  /** Every way into and out of PUBLISHED, with the same expectations for each. */
  const ways: Array<[string, PostStatus, "published" | "unpublished", (post: Post) => Promise<{ status: number }>]> = [
    ["PATCH", "APPROVED", "published", (post) => save(post, { status: "PUBLISHED" })],
    ["review", "APPROVED", "published", (post) => step(post, { action: "publish" })],
    ["review from a schedule", "SCHEDULED", "published", (post) => step(post, { action: "publish" })],
    ["PATCH", "PUBLISHED", "unpublished", (post) => save(post, { status: "DRAFT" })],
    ["review", "PUBLISHED", "unpublished", (post) => step(post, { action: "unpublish" })],
  ];

  test.each(ways)("%s from %s: %s", async (_name, from, event, change) => {
    const post = await postIn(from, await createUser("writer"));
    signIn(await createUser("editor"));

    expect((await change(post)).status).toBe(200);
    expect(await auditActions(post.id)).toEqual([event === "published" ? "post:publish" : "post:unpublish"]);
    expect(await eventsFor(post)).toEqual([`post.${event}`]);
    const [revision] = await prisma.postRevision.findMany({ where: { postId: post.id } });
    expect(revision.reason).toBe(event === "published" ? "publish" : "manual");
    expect(cacheCalls).toEqual(expect.arrayContaining(["tag:content", `/en/blog/${post.slug}`, `/id/blog/${post.slug}`]));
  });

  test("a refused change leaves no trace", async () => {
    const post = await createPost(await createUser("writer"));
    signIn(await createUser("editor"));
    await step(post, { action: "publish" });
    expect(await auditActions(post.id)).toEqual([]);
    expect(await eventsFor(post)).toEqual([]);
    expect(cacheCalls).toEqual([]);
    expect(await prisma.postRevision.count({ where: { postId: post.id } })).toBe(0);
  });

  test("renaming a live post refreshes the old and the new address", async () => {
    const post = await postIn("PUBLISHED", await createUser("writer"));
    signIn(await createUser("editor"));
    const slug = unique("renamed");
    await save(post, { slug });
    expect(cacheCalls).toEqual(expect.arrayContaining([`/en/blog/${post.slug}`, `/en/blog/${slug}`]));
    expect(await eventsFor(post)).toEqual(["post.updated"]);
  });

  test("deleting a live post announces that it is gone", async () => {
    const post = await postIn("PUBLISHED", await createUser("writer"));
    signIn(await createUser("editor"));
    expect((await call(DELETE, { method: "DELETE", params: { id: post.id } })).status).toBe(200);
    expect(await eventsFor(post)).toEqual(["post.unpublished"]);
    expect(await auditActions(post.id)).toEqual(["post:delete"]);
    expect(cacheCalls).toContain(`/en/blog/${post.slug}`);
    expect(await prisma.post.count({ where: { id: post.id } })).toBe(0);
  });
});

describe("dates", () => {
  let editor: SessionUser;
  const inFuture = () => new Date(Date.now() + 3_600_000).toISOString();

  it("rejects scheduled posts without a future publish time", async () => {
    const writer = await createUser("writer");
    signIn((editor = await createUser("editor")));

    const missing = await save(await postIn("APPROVED", writer), { status: "SCHEDULED", publishedAt: null });
    expect(missing).toMatchObject({ status: 400, body: { error: "Scheduled posts require a future publish time" } });
    const past = await save(await postIn("APPROVED", writer), { status: "SCHEDULED", publishedAt: "2020-01-01T00:00:00Z" });
    expect(past).toMatchObject({ status: 400, body: { error: "Scheduled publish time must be in the future" } });
  });

  it("never publishes with a date in the future, and allows an earlier one", async () => {
    const writer = await createUser("writer");
    signIn((editor = await createUser("editor")));

    const now = await save(await postIn("APPROVED", writer), { status: "PUBLISHED", publishedAt: inFuture() });
    expect(new Date(now.body.post.publishedAt).getTime()).toBeLessThanOrEqual(Date.now());
    const backdated = await save(await postIn("APPROVED", writer), { status: "PUBLISHED", publishedAt: "2024-05-01T08:00:00.000Z" });
    expect(backdated.body.post.publishedAt).toBe("2024-05-01T08:00:00.000Z");
    expect(editor.role).toBe("editor");
  });

  it("moves a schedule without a new review, for those who may publish", async () => {
    const writer = await createUser("writer");
    const post = await postIn("SCHEDULED", writer);
    const later = inFuture();

    signIn(writer);
    expect((await save(post, { publishedAt: later })).status).toBe(403);
    signIn(await createUser("editor"));
    const moved = await save(post, { publishedAt: later });
    expect(moved.body.post).toMatchObject({ status: "SCHEDULED", publishedAt: later });
    expect(await auditActions(post.id)).toEqual(["post:scheduled"]);
  });

  it("keeps the original date when a post is republished", async () => {
    const post = await postIn("PUBLISHED", await createUser("writer"));
    signIn(await createUser("admin"));
    await step(post, { action: "unpublish" });
    const again = await step(post, { action: "publish", override: true });
    expect(again.body.post.publishedAt).toBe(post.publishedAt?.toISOString());
  });
});

describe("content", () => {
  test("creates a draft with every field, and saves only what changed", async () => {
    const writer = await createUser("writer");
    signIn(writer);
    const slug = unique("complete");
    const fields = {
      title: "Complete post",
      slug,
      summary: "Summary",
      contentMdx: "Body",
      coverUrl: "/uploads/cover.png",
      seoTitle: "SEO title",
      seoDescription: "SEO description",
      canonicalUrl: "https://example.com/original",
      ogImageUrl: "https://example.com/og.png",
    };
    const created = await call(createPostRoute, { body: { ...fields, tags: ["Next.js", "next.js", "Café", "日本語"] } });
    expect(created).toMatchObject({ status: 201, body: { post: { ...fields, status: "DRAFT", authorId: writer.id } } });
    expect(created.body.post.tags.map(({ tag }: { tag: { slug: string } }) => tag.slug).sort()).toEqual(["cafe", "nextjs", "日本語"]);

    const post = await reload(created.body.post);
    const cleared = await save(post, { seoTitle: "", coverUrl: null });
    expect(cleared.body.post).toMatchObject({ seoTitle: null, coverUrl: null, seoDescription: "SEO description" });
    expect(cleared.body.post.tags).toHaveLength(3);

    const same = await save(await reload(post));
    expect(same.body.post.updatedAt).toBe(cleared.body.post.updatedAt);
  });

  test("C, C# and C++ are three tags, also when an old tag has the address of another", async () => {
    signIn(await createUser("writer"));
    // From the time when signs were dropped.
    await prisma.tag.deleteMany({ where: { OR: [{ slug: "c" }, { name: { in: ["C", "C#", "C++"] } }] } });
    const old = await prisma.tag.create({ data: { slug: "c", name: "C++" } });
    const created = await call(createPostRoute, { body: { title: "Three languages", slug: unique("languages"), contentMdx: "Text", tags: ["C#", "C++", "C", "c#"] } });
    type Row = { tag: { id: string; name: string; slug: string } };
    const tags = (created.body.post.tags as Row[]).map(({ tag }) => tag);
    expect(Object.fromEntries(tags.map(({ name, slug }) => [name, slug]))).toEqual({ C: "c-1", "C#": "c-sharp", "C++": "c" });
    expect(tags.find(({ name }) => name === "C++")?.id).toBe(old.id);

    const again = await save(await reload(created.body.post), { tags: ["C++", "C", "C#"] });
    expect(again.body.post.updatedAt).toBe(created.body.post.updatedAt);
  });

  test("a live post cannot get a date in the future", async () => {
    const post = await createPost(await createUser("writer"), { status: "PUBLISHED", publishedAt: new Date("2019-05-01T00:00:00.000Z") });
    signIn(await createUser("editor"));
    const refused = await save(post, { publishedAt: new Date(Date.now() + 86_400_000).toISOString() });
    expect(refused).toMatchObject({ status: 400, body: { error: expect.stringContaining("cannot be in the future") } });
    expect((await reload(post)).publishedAt?.getUTCFullYear()).toBe(2019);
    // The clock of a computer may be a little ahead.
    expect((await save(post, { publishedAt: new Date(Date.now() + 60_000).toISOString() })).status).toBe(200);
    expect((await reload(post)).publishedAt!.getTime()).toBeLessThanOrEqual(Date.now());
  });

  test("gives a taken slug a suffix", async () => {
    const existing = await createPost(await createUser("writer"));
    signIn(await createUser("writer"));
    const created = await call(createPostRoute, { body: { title: "Same", slug: existing.slug } });
    expect(created.body.post.slug).toBe(`${existing.slug}-1`);
  });

  test("rejects links that could run scripts", async () => {
    const post = await createPost(await createUser("writer"));
    signIn(await createUser("editor"));
    for (const coverUrl of ["javascript:alert(1)", "data:text/html,x", "//evil.example", "not a url"]) {
      expect((await save(post, { coverUrl })).body.issues?.[0].path).toBe("coverUrl");
    }
  });

  test("collects autosaves in one revision and keeps manual saves apart", async () => {
    const writer = await createUser("writer");
    let post = await createPost(writer);
    signIn(writer);
    for (const [contentMdx, revisionReason] of [["a", "autosave"], ["ab", "autosave"], ["abc", "manual"], ["abcd", "autosave"]]) {
      expect((await save(post, { contentMdx, revisionReason })).status).toBe(200);
      post = await reload(post);
    }
    const revisions = await prisma.postRevision.findMany({ where: { postId: post.id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
    expect(revisions.map(({ reason, contentMdx }) => [reason, contentMdx])).toEqual([
      ["autosave", "ab"],
      ["manual", "abc"],
      ["autosave", "abcd"],
    ]);
    expect(await auditActions(post.id)).toEqual(["post:update"]);
  });

  it("mints an expiring draft preview link for an authorized editor", async () => {
    const post = await createPost(await createUser("writer"));
    signIn(await createUser("editor"));
    const response = await call(mintPreview, { method: "POST", params: { id: post.id } });
    expect(response.status).toBe(200);
    expect(response.body.previewUrl).toMatch(new RegExp(`^/preview/posts/${post.id}\\?token=`));
    expect(response.body.expiresAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
});
