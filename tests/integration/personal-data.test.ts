import { afterEach, describe, expect, test, vi } from "vitest";

import { GET as exportData } from "@/app/api/account/export/route";
import { DELETE as deleteAccount } from "@/app/api/account/route";
import { DELETE as deleteUser, PATCH as updateUser } from "@/app/api/admin/users/[id]/route";
import { GET as listUsers } from "@/app/api/admin/users/route";
import { startMfaSetup } from "@/lib/account/mfa";
import { hashPassword } from "@/lib/account/password";
import { eraseAccount } from "@/lib/account/personal-data";
import { createSession, loadSession } from "@/lib/account/sessions";
import { currentStep, totpCode } from "@/lib/account/totp";
import { listAuditLog } from "@/lib/admin/audit";
import { badRequest } from "@/lib/api/errors";
import { getPost } from "@/lib/blog/queries";
import { queueEmail } from "@/lib/email";
import { cleanUp } from "@/lib/jobs/cleanup";
import { updateStatistics } from "@/lib/statistics/rollup";

import { emailsTo } from "./helpers/email";
import { createComment, createPost, createUser, prisma, unique, withLock } from "./helpers/fixtures";
import { cacheCalls } from "./helpers/next";
import { call } from "./helpers/request";
import { signIn } from "./helpers/session";

const PASSWORD = "olive-tractor-91";
const passwordHash = await hashPassword(PASSWORD);
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);

/** Pretends that this is the last owner. Deactivating all others would break tests that run at the same time. */
const lastOwner = vi.hoisted(() => ({ id: "" }));
vi.mock("@/lib/users/admin", async (original) => {
  const real = await original<typeof import("@/lib/users/admin")>();
  return {
    ...real,
    assertNotLastSuperadmin: async (tx: Parameters<typeof real.assertNotLastSuperadmin>[0], id: string) => {
      if (id === lastOwner.id) {
        throw badRequest("Cannot remove the last superadmin.");
      }
      await real.assertNotLastSuperadmin(tx, id);
    },
  };
});
const row = (id: string) => prisma.user.findUniqueOrThrow({ where: { id } });

afterEach(async () => {
  vi.unstubAllEnvs();
  await prisma.siteSetting.deleteMany({ where: { key: "retention" } });
});

/** Somebody who used everything there is. */
let people = 0;
async function busyWriter() {
  const slug = unique("jane");
  const [name, bio, ipAddress] = [`Jane ${slug}`, `Writes about ${slug}`, `192.0.2.${(people += 1)}00`];
  const user = await createUser("writer", { passwordHash, emailVerifiedAt: new Date(), name, slug, bio });
  const session = await createSession(user.id, { userAgent: "Firefox", ipAddress });
  const post = await createPost(user, { status: "PUBLISHED", publishedAt: daysAgo(1), contentMdx: "My words" });
  const other = await createPost(await createUser("writer"), { status: "PUBLISHED", publishedAt: daysAgo(1) });
  const comment = await createComment(other.id, { authorName: name, authorEmail: user.email, content: "I agree", status: "APPROVED", notifyReplies: true });
  // Weekly, so that the tests of the newsletter, which may run right now, send nothing to this address.
  await prisma.subscriber.create({ data: { email: user.email, status: "ACTIVE", confirmedAt: new Date(), frequency: "WEEKLY", lastDigestAt: new Date() } });
  await prisma.bookmark.create({ data: { userId: user.id, postId: other.id } });
  await prisma.aIAuditLog.create({ data: { userId: user.id, task: "draft", promptHash: "0".repeat(64), promptExcerpt: "Secret plans", model: "m", provider: "p" } });
  await prisma.aIUsage.create({ data: { userId: user.id, task: "draft", model: "m", provider: "p", tokensIn: 5, usd: 0 } });
  await prisma.apiKey.create({ data: { name: "Script", keyHash: unique("hash"), keyPrefix: "devlogia_sk", keyLast4: "abcd", createdById: user.id } });
  const inviter = await createUser("superadmin");
  await prisma.auditLog.createMany({
    data: [
      { userId: inviter.id, action: "user:invite", targetId: "token", meta: { email: user.email, role: "writer" } },
      { userId: user.id, action: "post:publish", targetId: post.id },
    ],
  });
  await queueEmail(prisma, { kind: "invite", to: user.email, message: { subject: "S", heading: "H", paragraphs: [], footer: "F" } });
  return { user, slug, name, bio, ipAddress, session, post, other, comment, inviter };
}

/** Every place in the database where a text still appears. */
async function tracesOf(text: string) {
  const columns = await prisma.$queryRaw<Array<{ t: string; c: string }>>`
    SELECT TABLE_NAME AS t, COLUMN_NAME AS c FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND DATA_TYPE IN ('varchar', 'char', 'text', 'longtext', 'mediumtext', 'json')`;
  const found: string[] = [];
  for (const { t, c } of columns) {
    const [{ n }] = await prisma.$queryRawUnsafe<Array<{ n: bigint }>>(`SELECT COUNT(*) AS n FROM \`${t}\` WHERE CAST(\`${c}\` AS CHAR) LIKE ?`, `%${text}%`);
    if (n > 0) {
      found.push(`${t}.${c}`);
    }
  }
  return found;
}

describe("downloading my data", () => {
  test("contains everything about me and nothing about others", async () => {
    const { user, name, bio, ipAddress, post, other, comment } = await busyWriter();
    signIn(user);
    const response = await call(exportData);
    expect(response.headers.get("content-disposition")).toMatch(/^attachment; filename="my-data-/);
    const { account, data, totals } = response.body;
    expect(account).toMatchObject({ email: user.email, name, bio });
    expect(data.posts).toMatchObject([{ id: post.id, contentMdx: "My words" }]);
    expect(data.comments).toMatchObject([{ id: comment.id, content: "I agree" }]);
    expect(data.savedArticles).toMatchObject([{ post: { slug: other.slug } }]);
    expect(data.devices).toMatchObject([{ userAgent: "Firefox", ipAddress }]);
    expect(data.aiRequests).toMatchObject([{ promptExcerpt: "Secret plans" }]);
    expect(data.newsletter).toMatchObject([{ status: "ACTIVE" }]);
    expect(totals).toMatchObject({ posts: 1, apiKeys: 1, activity: 1 });
    const text = JSON.stringify(response.body);
    for (const secret of [passwordHash, "keyHash", "passwordHash", "mfaSecret", "tokenHash"]) {
      expect(text).not.toContain(secret);
    }
  });

  test("leaves out comments when nobody confirmed the address", async () => {
    const user = await createUser("writer");
    await createComment((await createPost(user)).id, { authorEmail: user.email });
    signIn(user);
    expect((await call(exportData)).body.data).toMatchObject({ comments: [], newsletter: [] });
  });
});

describe("deleting my account", () => {
  test("removes the person everywhere and keeps the work", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "none");
    const { user, slug, name, bio, ipAddress, session, post, comment, inviter } = await busyWriter();
    await prisma.postTranslation.create({ data: { postId: post.id, locale: "id", title: "T", contentMdx: "T", sourceHash: "x", editorId: user.id } });
    const syncedAt = new Date("2020-01-01T00:00:00.000Z");
    await prisma.subscriber.update({ where: { email: user.email }, data: { syncedAt } });
    signIn(user);
    expect((await call(deleteAccount, { method: "DELETE", body: { password: "wrong" } })).status).toBe(400);
    expect((await row(user.id)).deletedAt).toBeNull();
    expect((await call(deleteAccount, { method: "DELETE", body: { password: PASSWORD } })).status).toBe(200);

    expect(await tracesOf(user.email)).toEqual(["Subscriber.email"]);
    for (const text of [name, slug, bio, ipAddress]) {
      expect(await tracesOf(text)).toEqual([]);
    }
    // The newsletter address goes with a later cleanup, once an external service knows. The tests of the
    // newsletter tell that service about everybody, maybe in this moment.
    const subscriber = await prisma.subscriber.findUniqueOrThrow({ where: { email: user.email } });
    expect(subscriber.status).toBe("UNSUBSCRIBED");
    expect(subscriber.syncedAt).not.toEqual(syncedAt);

    expect(await getPost(post.slug, "en")).toMatchObject({ author: { name: null, slug: null } });
    expect(cacheCalls.length).toBeGreaterThan(0);
    expect(await prisma.comment.findUniqueOrThrow({ where: { id: comment.id } })).toMatchObject({ content: "I agree", authorName: "", authorEmail: "", notifyReplies: false });
    expect(await loadSession({ userId: user.id, sessionId: session.sessionId, tokenVersion: session.tokenVersion })).toBeNull();
    expect(await prisma.apiKey.findMany({ where: { createdById: user.id } })).toMatchObject([{ status: "REVOKED" }]);

    // The log still says what happened, but not who it was.
    const { entries } = await listAuditLog({ search: user.id, limit: 20 });
    expect(entries).toMatchObject([
      { action: "user:delete", actor: "Deleted account" },
      { action: "post:publish", actor: "Deleted account" },
    ]);
    expect(await prisma.auditLog.findFirstOrThrow({ where: { userId: inviter.id, action: "user:invite" } })).toMatchObject({ meta: { role: "writer" } });
  });

  test("sends a last email, and none after it", async () => {
    const { user } = await busyWriter();
    signIn(user);
    await call(deleteAccount, { method: "DELETE", body: { password: PASSWORD } });
    expect((await emailsTo(user.email)).map(({ kind }) => kind)).toEqual(["account-deleted"]);
    const { email } = await row(user.id);
    await queueEmail(prisma, { kind: "post-approved", to: email, message: { subject: "S", heading: "H", paragraphs: [], footer: "F" } });
    expect(await emailsTo(email)).toEqual([]);
  });

  test("needs the second factor when there is one", async () => {
    const user = await createUser("writer", { passwordHash });
    const { secret } = await startMfaSetup(user);
    await prisma.user.update({ where: { id: user.id }, data: { mfaEnabledAt: new Date() } });
    signIn(user);
    const attempt = async (code?: string) => (await call(deleteAccount, { method: "DELETE", body: { password: PASSWORD, code } })).status;
    expect(await attempt()).toBe(400);
    expect(await attempt("000000")).toBe(400);
    expect(await attempt(totpCode(secret, currentStep()))).toBe(200);
  });

  test("the last owner cannot leave the site without one", async () => {
    const owner = await createUser("superadmin", { passwordHash });
    lastOwner.id = owner.id;
    signIn(owner);
    expect((await call(deleteAccount, { method: "DELETE", body: { password: PASSWORD } })).status).toBe(400);
    expect((await row(owner.id)).deletedAt).toBeNull();
  });

  test("somebody with the same address who never confirmed it keeps other people's comments out of it", async () => {
    const user = await createUser("writer");
    const comment = await createComment((await createPost(user)).id, { authorName: "Somebody", authorEmail: user.email });
    await prisma.$transaction((tx) => eraseAccount(tx, user.id));
    expect((await prisma.comment.findUniqueOrThrow({ where: { id: comment.id } })).authorName).toBe("Somebody");
  });
});

describe("deleting somebody else's account", () => {
  test("works for people who wrote something, and the account cannot come back", async () => {
    const { user, post } = await busyWriter();
    signIn(await createUser("superadmin"));
    expect((await call(deleteUser, { method: "DELETE", params: { id: user.id } })).status).toBe(200);
    expect(await prisma.post.count({ where: { id: post.id } })).toBe(1);
    expect((await call(updateUser, { method: "PATCH", params: { id: user.id }, body: { isActive: true } })).status).toBe(404);
    const { users } = (await call(listUsers, { path: `/api/admin/users?q=${user.id}` })).body;
    expect(users).toEqual([]);
  });
});

describe("the daily cleanup", () => {
  /** Other tests share the database, so the cleanup happens in 1995 and only sees rows from before. */
  const TODAY = new Date("1995-06-15T12:00:00Z");
  const daysAgo = (days: number) => new Date(TODAY.getTime() - days * 86_400_000);

  test("deletes what is too old, and keeps the numbers", async () => {
    const user = await createUser("writer");
    const path = `/blog/${unique("old")}`;
    const visit = (days: number) => ({ id: unique("visit"), path, visitor: unique("v"), createdAt: daysAgo(days), depth: 100, seconds: 10 });
    await prisma.pageView.createMany({ data: [visit(40), visit(40), visit(1)] });
    const email = (status: "PENDING" | "DELIVERED", days: number) =>
      prisma.emailMessage.create({ // Other test files send what is due.
        data: { kind: "test", recipient: `${unique("r")}@devlogia.test`, status, createdAt: daysAgo(days), nextAttemptAt: new Date("2100-01-01") }, select: { id: true } });
    const [sent, waiting, recent] = [await email("DELIVERED", 40), await email("PENDING", 40), await email("DELIVERED", 1)];
    const event = await prisma.outboxEvent.create({ data: { eventType: "post.published", payload: {}, status: "PROCESSED", createdAt: daysAgo(40) } });
    const retried = await prisma.outboxEvent.create({
      data: { eventType: "post.published", payload: {}, status: "PROCESSED", createdAt: daysAgo(40), deliveries: { create: { url: "https://example.com" } } },
    });
    const session = await prisma.userSession.create({ data: { userId: user.id, expiresAt: daysAgo(1) } });
    const subscriber = (data: { status: "PENDING" | "UNSUBSCRIBED" | "ACTIVE"; createdAt: Date; unsubscribedAt?: Date }) =>
      prisma.subscriber.create({ data: { email: `${unique("s")}@devlogia.test`, ...data }, select: { id: true } });
    const never = await subscriber({ status: "PENDING", createdAt: daysAgo(40) });
    const left = await subscriber({ status: "UNSUBSCRIBED", createdAt: daysAgo(90), unsubscribedAt: daysAgo(40) });
    const reader = await subscriber({ status: "ACTIVE", createdAt: daysAgo(900) });
    const old = await prisma.auditLog.create({ data: { action: "post:publish", createdAt: daysAgo(900) } });
    const telemetry = await prisma.auditLog.create({ data: { action: "telemetry:scroll", createdAt: daysAgo(1) } });

    await updateStatistics(daysAgo(41));
    const removed = await cleanUp(TODAY);
    expect(removed.visits).toBeGreaterThanOrEqual(2);
    expect(await prisma.pageView.count({ where: { path } })).toBe(1);
    expect((await prisma.pageStat.aggregate({ where: { path }, _sum: { views: true } }))._sum.views).toBe(3);

    const ids = (rows: Array<{ id: string }>) => rows.map(({ id }) => id).sort();
    expect(ids(await prisma.emailMessage.findMany({ where: { id: { in: [sent.id, waiting.id, recent.id] } } }))).toEqual([waiting.id, recent.id].sort());
    expect(ids(await prisma.outboxEvent.findMany({ where: { id: { in: [event.id, retried.id] } } }))).toEqual([retried.id]);
    expect(await prisma.userSession.count({ where: { id: session.id } })).toBe(0);
    expect(ids(await prisma.subscriber.findMany({ where: { id: { in: [never.id, left.id, reader.id] } } }))).toEqual([reader.id]);
    // Nobody set a limit for the audit log, so it stays.
    expect(ids(await prisma.auditLog.findMany({ where: { id: { in: [old.id, telemetry.id] } } }))).toEqual([old.id]);

    // Counting again after the visits are gone must not change the past.
    await cleanUp(TODAY);
    expect((await prisma.pageStat.aggregate({ where: { path }, _sum: { views: true } }))._sum.views).toBe(3);
  });

  test("uses the times in the settings", async () => {
    const entry = (days: number) => prisma.auditLog.create({ data: { action: "post:publish", createdAt: daysAgo(days) }, select: { id: true } });
    const [older, newer] = [await entry(400), await entry(300)];
    await prisma.siteSetting.create({ data: { key: "retention", value: { auditDays: 365 } } });
    await cleanUp(TODAY);
    expect(await prisma.auditLog.findMany({ where: { id: { in: [older.id, newer.id] } }, select: { id: true } })).toEqual([newer]);
  });

  test("waits until an external newsletter service knows who left", async () => {
    vi.stubEnv("NEWSLETTER_PROVIDER", "buttondown");
    vi.stubEnv("BUTTONDOWN_API_KEY", "key");
    const leave = (syncedAt: Date | null) =>
      prisma.subscriber.create({ data: { email: `${unique("s")}@devlogia.test`, status: "UNSUBSCRIBED", unsubscribedAt: daysAgo(40), syncedAt }, select: { id: true } });
    await withLock("subscribers", async () => {
      const [told, waiting] = [await leave(daysAgo(39)), await leave(null)];
      await cleanUp(TODAY);
      expect(await prisma.subscriber.findMany({ where: { id: { in: [told.id, waiting.id] } }, select: { id: true } })).toEqual([waiting]);
    });
  });
});
