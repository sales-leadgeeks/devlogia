import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { POST as moderate } from "@/app/api/admin/comments/bulk/route";
import { GET as adminList } from "@/app/api/admin/comments/route";
import { GET as readSettingsRoute, PUT as saveSettings } from "@/app/api/admin/settings/[group]/route";
import { GET as listRoute, POST as postRoute } from "@/app/api/posts/[id]/comments/route";
import { POST as unsubscribe } from "@/app/api/unsubscribe/replies/route";
import { resetRateLimits } from "@/lib/ratelimit";
import type { Settings } from "@/lib/settings";

import { emailsTo } from "./helpers/email";
import { auditActions, createComment, createPost, createUser, prisma, unique } from "./helpers/fixtures";
import { call } from "./helpers/request";
import { signIn, signOut } from "./helpers/session";

/**
 * Settings are one row for the whole site, so the tests replace what the service reads instead of
 * writing it: other files run at the same time.
 */
const { settings } = vi.hoisted(() => ({ settings: { value: {} as Record<string, unknown> } }));
vi.mock("@/lib/settings", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/settings")>();
  return { ...original, readSettings: async (group: "comments") => original.settingsSchema(group).parse(settings.value) };
});
const configure = (value: Partial<Settings<"comments">>) => (settings.value = value);

const livePost = async (data = {}) =>
  createPost(await createUser("writer"), { status: "PUBLISHED", publishedAt: new Date(Date.now() - 60_000), ...data });
const reader = () => ({ authorName: "Ada", authorEmail: `${unique("ada")}@example.com`, elapsedMs: 9000 });
const send = (postId: string, body: object) => {
  resetRateLimits();
  return call(postRoute, { params: { id: postId }, body: { ...reader(), content: `Good point ${unique("text")}`, ...body } });
};
const statusOf = async (postId: string) => (await prisma.comment.findFirstOrThrow({ where: { postId }, orderBy: { createdAt: "desc" } })).status;
const visible = async (postId: string) => (await call(listRoute, { params: { id: postId } })).body;

beforeEach(() => {
  configure({});
  vi.stubEnv("EMAIL_PROVIDER", "log");
});
afterEach(() => vi.unstubAllEnvs());

describe("new comments", () => {
  test("wait for a decision, and nobody sees them until then", async () => {
    const post = await livePost();
    const response = await send(post.id, {});
    expect(response).toMatchObject({ status: 202, body: { status: "pending", comment: null } });
    expect(await visible(post.id)).toEqual({ comments: [], isOpen: true });

    signIn(await createUser("editor"));
    const { id } = await prisma.comment.findFirstOrThrow({ where: { postId: post.id } });
    expect((await call(moderate, { body: { ids: [id], action: "approve" } })).body).toEqual({ count: 1 });
    const { comments } = await visible(post.id);
    expect(comments).toHaveLength(1);
    expect(JSON.stringify(comments)).not.toContain("example.com");
  });

  test("follow the setting of the site, but never when something looks odd", async () => {
    configure({ autoApprove: "always" });
    const post = await livePost();
    expect((await send(post.id, {})).body).toMatchObject({ status: "approved", comment: { authorName: "Ada" } });
    expect((await send(post.id, { content: "See https://example.com for more" })).body.status).toBe("pending");
    expect(await statusOf(post.id)).toBe("PENDING");

    configure({ autoApprove: "returning" });
    const known = reader();
    await createComment(post.id, { authorEmail: known.authorEmail, status: "APPROVED" });
    expect((await send(post.id, known)).body.status).toBe("approved");
    expect((await send(post.id, {})).body.status).toBe("pending");
  });

  test("spam gets the same answer as every other comment, with the reason for moderators", async () => {
    configure({ autoApprove: "always" });
    const post = await livePost();
    const response = await send(post.id, { website: "https://spam.example" });
    expect(response).toMatchObject({ status: 202, body: { status: "pending", comment: null } });
    expect(await prisma.comment.findFirstOrThrow({ where: { postId: post.id } })).toMatchObject({
      status: "SPAM",
      flags: "filled in a hidden field",
    });
  });

  test("the same text again counts once, and as spam on other posts", async () => {
    const [post, other, third] = [await livePost(), await livePost(), await livePost()];
    const body = { ...reader(), content: `Great ${unique("copy")}` };
    await send(post.id, body);
    await send(post.id, body);
    expect(await prisma.comment.count({ where: { postId: post.id } })).toBe(1);
    await send(other.id, body);
    await send(third.id, body);
    expect(await statusOf(third.id)).toBe("SPAM");
  });

  test("are refused on drafts, closed posts and answers to hidden comments", async () => {
    const draft = await createPost(await createUser("writer"));
    expect((await send(draft.id, {})).status).toBe(404);
    const post = await livePost();
    const hidden = await createComment(post.id, { status: "PENDING" });
    expect((await send(post.id, { parentId: hidden.id })).status).toBe(400);
    expect((await send(post.id, { content: "x".repeat(5001) })).status).toBe(400);

    configure({ closeAfterDays: 30 });
    const old = await livePost({ publishedAt: new Date(Date.now() - 31 * 86_400_000) });
    expect((await send(old.id, {})).status).toBe(403);
    expect((await visible(old.id)).isOpen).toBe(false);
    configure({ isOpen: false });
    expect((await send(post.id, {})).status).toBe(403);
  });

  test("are limited per address", async () => {
    const post = await livePost();
    resetRateLimits();
    const headers = { "x-forwarded-for": "203.0.113.9" };
    const statuses: number[] = [];
    for (let index = 0; index < 7; index += 1) {
      statuses.push((await call(postRoute, { params: { id: post.id }, headers, body: { ...reader(), content: `Text ${index}` } })).status);
    }
    expect(statuses.slice(0, 5)).toEqual([202, 202, 202, 202, 202]);
    expect(statuses.at(-1)).toBe(429);
  });

  test("the author of the post hears about it, once per hour", async () => {
    const author = await createUser("writer");
    const post = await createPost(author, { status: "PUBLISHED", publishedAt: new Date(Date.now() - 1000) });
    resetRateLimits();
    const post2 = (content: string) => call(postRoute, { params: { id: post.id }, body: { ...reader(), content } });
    await post2("First thought");
    await post2("Second thought");
    expect((await emailsTo(author.email)).map(({ kind }) => kind)).toEqual(["comment-waiting"]);
  });
});

describe("replies", () => {
  test("join the thread and tell the person who was answered, once", async () => {
    const post = await livePost();
    const asker = `${unique("asker")}@example.com`;
    const question = await createComment(post.id, { authorEmail: asker, notifyReplies: true });
    const answer = await createComment(post.id, { parentId: question.id, replyToId: question.id });

    await send(post.id, { authorName: "Grace", parentId: answer.id, content: `To the answer ${unique("a")}` });
    const nested = await prisma.comment.findFirstOrThrow({ where: { postId: post.id, authorName: "Grace" } });
    expect(nested).toMatchObject({ parentId: question.id, replyToId: answer.id });

    await send(post.id, { authorName: "Linus", parentId: question.id, content: `To the question ${unique("q")}` });
    const reply = await prisma.comment.findFirstOrThrow({ where: { postId: post.id, authorName: "Linus" } });
    expect(await emailsTo(asker)).toEqual([]);

    signIn(await createUser("editor"));
    const decide = (action: string) => call(moderate, { body: { ids: [reply.id], action } });
    await decide("approve");
    await decide("pending");
    await decide("approve");
    const emails = await prisma.emailMessage.findMany({ where: { recipient: asker } });
    expect(emails.map(({ kind }) => kind)).toEqual(["comment-reply"]);
  });

  test("a link in the email stops them", async () => {
    const post = await livePost();
    const asker = `${unique("asker")}@example.com`;
    const question = await createComment(post.id, { authorEmail: asker, notifyReplies: true });
    configure({ autoApprove: "always" });
    const { signValue } = await import("@/lib/security/signed-link");
    signOut();
    expect((await call(unsubscribe, { body: { token: "made.up" } })).status).toBe(400);
    expect((await call(unsubscribe, { body: { token: signValue("comment-replies", asker) } })).status).toBe(200);
    await send(post.id, { parentId: question.id });
    expect(await prisma.emailMessage.count({ where: { recipient: asker } })).toBe(0);
  });
});

describe("moderation", () => {
  test("changes only what the moderator may change", async () => {
    const writer = await createUser("writer");
    const mine = await createComment((await createPost(writer)).id, { status: "PENDING" });
    const theirs = await createComment((await livePost()).id, { status: "PENDING" });
    signIn(writer);
    expect((await call(moderate, { body: { ids: [mine.id, theirs.id], action: "approve" } })).body).toEqual({ count: 1 });
    expect((await prisma.comment.findUniqueOrThrow({ where: { id: theirs.id } })).status).toBe("PENDING");
    expect((await call(moderate, { body: { ids: [mine.id], action: "delete" } })).status).toBe(403);
    expect((await call(moderate, { body: { ids: ["missing"], action: "spam" } })).status).toBe(404);
    signIn(await createUser("viewer"));
    expect((await call(moderate, { body: { ids: [mine.id], action: "spam" } })).status).toBe(403);
  });

  test("deletes a thread together with a reply that was selected as well", async () => {
    const post = await livePost();
    const parent = await createComment(post.id);
    const child = await createComment(post.id, { parentId: parent.id });
    signIn(await createUser("editor"));
    expect((await call(moderate, { body: { ids: [parent.id, child.id], action: "delete" } })).body.count).toBe(2);
    expect(await prisma.comment.count({ where: { postId: post.id } })).toBe(0);
    expect(await auditActions(parent.id)).toEqual(["comment:delete"]);
  });

  test("lists pages of a filtered queue with counts for every status", async () => {
    const writer = await createUser("writer");
    const post = await createPost(writer);
    for (const status of ["PENDING", "PENDING", "PENDING", "APPROVED", "SPAM"] as const) {
      await createComment(post.id, { status, content: status === "SPAM" ? "casino" : "text" });
    }
    signIn(writer);
    const first = await call(adminList, { path: "/api/x?status=PENDING&limit=2" });
    expect(first.body).toMatchObject({ counts: { PENDING: 3, APPROVED: 1, SPAM: 1 } });
    const second = await call(adminList, { path: `/api/x?status=PENDING&limit=2&cursor=${first.body.nextCursor}` });
    const ids = [...first.body.comments, ...second.body.comments].map(({ id }: { id: string }) => id);
    expect(new Set(ids).size).toBe(3);
    expect(second.body.nextCursor).toBeNull();
    expect((await call(adminList, { path: "/api/x?q=casino" })).body.comments).toHaveLength(1);
    expect((await call(adminList, { path: "/api/x?status=NOPE" })).status).toBe(400);
  });
});

test("settings are validated, audited and for the owner only", async () => {
  const params = { group: "comments" };
  const save = (body: object) => call(saveSettings, { method: "PUT", params, body });
  signIn(await createUser("admin"));
  expect((await save({ autoApprove: "always" })).status).toBe(403);
  const owner = await createUser("superadmin");
  signIn(owner);
  expect((await save({ autoApprove: "sometimes" })).status).toBe(400);
  expect((await save({ closeAfterDays: 90 })).body.settings).toEqual({ isOpen: true, autoApprove: "never", closeAfterDays: 90, notifyAuthors: true });
  expect(await prisma.auditLog.count({ where: { userId: owner.id, action: "settings:update" } })).toBe(1);
  expect((await prisma.siteSetting.findUniqueOrThrow({ where: { key: "comments" } })).value).toMatchObject({ closeAfterDays: 90 });
  await prisma.siteSetting.delete({ where: { key: "comments" } });
  expect((await call(readSettingsRoute, { params: { group: "nope" } })).status).toBe(400);
});
