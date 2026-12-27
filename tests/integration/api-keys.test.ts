import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { z } from "zod";

import { GET as analytics } from "@/app/api/analytics/route";
import { GET as listUsers } from "@/app/api/admin/users/route";
import { POST as issueKey } from "@/app/api/admin/api-keys/route";
import { DELETE as revokeKey } from "@/app/api/admin/api-keys/[id]/route";
import { POST as rotateKey } from "@/app/api/admin/api-keys/[id]/rotate/route";
import { GET as readPost, PATCH as editPost } from "@/app/api/posts/[id]/route";
import { GET as publicPosts, POST as writePost } from "@/app/api/posts/route";
import { route } from "@/lib/api/handler";
import type { Role } from "@/lib/rbac";
import type { ApiKeyScope } from "@/lib/security/api-key-scopes";

import { auditActions, createPost, createUser, prisma } from "./helpers/fixtures";
import { call } from "./helpers/request";
import { signIn, signOut } from "./helpers/session";

const bearer = (key: string) => ({ Authorization: `Bearer ${key}` });

async function issueAs(role: Role, body: { scopes: ApiKeyScope[]; expiresDays?: number | null }) {
  const owner = await createUser(role);
  signIn(owner);
  const response = await call(issueKey, { body: { name: "Test key", ...body } });
  signOut();
  return { owner, response, key: response.body.secretKey as string, id: response.body.record?.id as string };
}

// A route that needs an account, for behavior no shipped route shows on its own.
const whoami = route(
  { access: "post:create", apiKeyScope: "ai:use", body: z.object({}) },
  ({ user, apiKey }) => ({ userId: user.id, role: user.role, keyId: apiKey?.id ?? null }),
);

describe("enforcing scopes", () => {
  test("a key opens a route only with the right scope", async () => {
    const good = await issueAs("superadmin", { scopes: ["analytics:read"] });
    const wrong = await issueAs("superadmin", { scopes: ["posts:read"] });

    expect((await call(analytics)).status).toBe(401);
    expect((await call(analytics, { headers: bearer(good.key) })).status).toBe(200);
    expect((await call(analytics, { headers: { "X-Api-Key": good.key } })).status).toBe(200);
    expect((await call(analytics, { headers: bearer("devlogia_sk_nonsense") })).status).toBe(401);
    const denied = await call(analytics, { headers: bearer(wrong.key) });
    expect(denied).toMatchObject({ status: 403, body: { error: "API key lacks required scope: analytics:read" } });
  });

  test("admin:full satisfies every scope but does not open session-only routes", async () => {
    const { key } = await issueAs("superadmin", { scopes: ["admin:full"] });
    expect((await call(analytics, { headers: bearer(key) })).status).toBe(200);
    expect((await call(listUsers, { headers: bearer(key) })).status).toBe(401);
  });

  test("a public route still rejects a bad key instead of ignoring it", async () => {
    expect((await call(publicPosts)).status).toBe(200);
    expect((await call(publicPosts, { headers: bearer("devlogia_sk_nonsense") })).status).toBe(401);
  });

  test("a key acts as its owner and stops with them", async () => {
    const { owner, key, id } = await issueAs("admin", { scopes: ["ai:use"] });
    const request = () => call(whoami, { headers: bearer(key), body: {} });
    expect((await request()).body).toEqual({ userId: owner.id, role: "admin", keyId: id });

    const viewer = await prisma.role.findUniqueOrThrow({ where: { name: "VIEWER" } });
    await prisma.userRole.updateMany({ where: { userId: owner.id }, data: { roleId: viewer.id } });
    expect((await request()).status).toBe(403);

    await prisma.user.update({ where: { id: owner.id }, data: { isActive: false } });
    expect((await request()).status).toBe(401);
  });

  test("expired and revoked keys stop working", async () => {
    const { key, id } = await issueAs("superadmin", { scopes: ["analytics:read"], expiresDays: 1 });
    await prisma.apiKey.update({ where: { id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await call(analytics, { headers: bearer(key) })).body.error).toBe("API key has expired");

    const revoked = await issueAs("superadmin", { scopes: ["analytics:read"] });
    signIn(revoked.owner);
    expect((await call(revokeKey, { method: "DELETE", params: { id: revoked.id } })).status).toBe(200);
    signOut();
    expect((await call(analytics, { headers: bearer(revoked.key) })).status).toBe(401);
    expect(await auditActions(revoked.id)).toEqual(["api_key:issue", "api_key:revoke"]);
  });
});

describe("environment keys", () => {
  beforeEach(() => {
    process.env.API_KEYS = JSON.stringify([
      { name: "ops", key: "env-key-analytics-0001", scopes: ["analytics:read", "ai:use", "made:up"] },
    ]);
  });
  afterEach(() => {
    delete process.env.API_KEYS;
  });

  test("work for reading, but not for anything attributed to an account", async () => {
    expect((await call(analytics, { headers: bearer("env-key-analytics-0001") })).status).toBe(200);
    expect((await call(whoami, { headers: bearer("env-key-analytics-0001"), body: {} })).status).toBe(403);
  });
});

describe("issuing", () => {
  test.each([
    ["admin", "admin:full"],
  ] as Array<[Role, ApiKeyScope]>)("%s cannot grant %s", async (role, scope) => {
    const { response } = await issueAs(role, { scopes: ["posts:read", scope] });
    expect(response).toMatchObject({ status: 403, body: { error: `Your role cannot grant: ${scope}` } });
  });

  test("unknown scopes are rejected, not dropped", async () => {
    signIn(await createUser("superadmin"));
    for (const scopes of [["bogus:scope"], ["posts:read", "bogus:scope"], []]) {
      expect((await call(issueKey, { body: { name: "x", scopes } })).status).toBe(400);
    }
  });

  test("keys expire by default, and only the owner can issue one that does not", async () => {
    const byDefault = await issueAs("admin", { scopes: ["posts:read"] });
    const days = (new Date(byDefault.response.body.record.expiresAt).getTime() - Date.now()) / 86_400_000;
    expect(Math.round(days)).toBe(90);

    expect((await issueAs("admin", { scopes: ["posts:read"], expiresDays: null })).response.status).toBe(403);
    expect((await issueAs("admin", { scopes: ["posts:read"], expiresDays: 366 })).response.status).toBe(400);
    const forever = await issueAs("superadmin", { scopes: ["posts:read"], expiresDays: null });
    expect(forever.response.body.record.expiresAt).toBeNull();
  });
});

describe("rotation", () => {
  test("returns a working successor and retires the old secret after the overlap", async () => {
    const { owner, key, id } = await issueAs("superadmin", { scopes: ["analytics:read"], expiresDays: 30 });
    signIn(owner);
    const rotated = await call(rotateKey, { method: "POST", params: { id } });
    signOut();

    expect(rotated.status).toBe(201);
    expect(rotated.body.record).toMatchObject({ name: "Test key", scopes: ["analytics:read"], status: "active" });
    expect((await call(analytics, { headers: bearer(rotated.body.secretKey) })).status).toBe(200);
    expect((await call(analytics, { headers: bearer(key) })).status).toBe(200);
    const hoursLeft = (new Date(rotated.body.previous.expiresAt).getTime() - Date.now()) / 3_600_000;
    expect(Math.round(hoursLeft)).toBe(24);

    await prisma.apiKey.update({ where: { id }, data: { expiresAt: new Date(Date.now() - 1) } });
    expect((await call(analytics, { headers: bearer(key) })).status).toBe(401);
  });

  test("two rotations at once produce one successor", async () => {
    const { owner, id } = await issueAs("superadmin", { scopes: ["posts:read"] });
    signIn(owner);
    const results = await Promise.all([1, 2].map(() => call(rotateKey, { method: "POST", params: { id } })));
    expect(results.map((result) => result.status).sort()).toEqual([201, 404]);
    expect(await prisma.apiKey.count({ where: { createdById: owner.id } })).toBe(2);
  });

  test("an admin cannot take over a key with scopes beyond their role", async () => {
    const { id } = await issueAs("superadmin", { scopes: ["admin:full"] });
    signIn(await createUser("admin"));
    expect((await call(rotateKey, { method: "POST", params: { id } })).status).toBe(403);
    expect((await call(rotateKey, { method: "POST", params: { id: "env_sdk_token" } })).status).toBe(400);
    expect((await call(rotateKey, { method: "POST", params: { id: "missing" } })).status).toBe(404);
  });
});

describe("writing posts with a key", () => {
  test("creates and edits a draft as the owner of the key", async () => {
    const { owner, key } = await issueAs("admin", { scopes: ["posts:write", "posts:read"] });
    const headers = bearer(key);

    const created = await call(writePost, { headers, body: { title: "From a script", contentMdx: "Hello" } });
    expect(created).toMatchObject({ status: 201, body: { post: { status: "DRAFT" } } });
    const { id, updatedAt } = created.body.post;
    expect(await prisma.post.findUniqueOrThrow({ where: { id } })).toMatchObject({ authorId: owner.id });

    const read = await call(readPost, { headers, params: { id } });
    expect(read.body.post).toMatchObject({ contentMdx: "Hello", status: "DRAFT", updatedAt });

    const edit = { title: "From a script", slug: "from-a-script", contentMdx: "Hello again", expectedUpdatedAt: updatedAt };
    expect((await call(editPost, { method: "PATCH", headers, params: { id }, body: edit })).body.post.contentMdx).toBe("Hello again");
    expect((await call(editPost, { method: "PATCH", headers, params: { id }, body: edit })).status).toBe(409);
    expect((await call(editPost, { method: "PATCH", headers, params: { id }, body: { ...edit, action: "publish" } })).status).toBe(409);
  });

  test("needs the write scope and an owner who may write", async () => {
    const { owner, key } = await issueAs("admin", { scopes: ["posts:read"] });
    expect((await call(writePost, { headers: bearer(key), body: { title: "Not allowed" } })).status).toBe(403);
    expect((await call(writePost, { body: { title: "Not allowed" } })).status).toBe(401);

    const writing = await issueAs("admin", { scopes: ["posts:write"] });
    const viewer = await prisma.role.findUniqueOrThrow({ where: { name: "VIEWER" } });
    await prisma.userRole.updateMany({ where: { userId: writing.owner.id }, data: { roleId: viewer.id } });
    expect((await call(writePost, { headers: bearer(writing.key), body: { title: "Not allowed" } })).status).toBe(403);
    expect(owner.id).not.toBe(writing.owner.id);
  });

  test("strangers read published posts only", async () => {
    const author = await createUser("writer");
    const live = await createPost(author, { status: "PUBLISHED", publishedAt: new Date(Date.now() - 1000) });
    const future = await createPost(author, { status: "PUBLISHED", publishedAt: new Date(Date.now() + 60_000) });
    const draft = await createPost(author);
    signOut();
    expect((await call(readPost, { params: { id: live.id } })).body.post.slug).toBe(live.slug);
    expect((await call(readPost, { params: { id: future.id } })).status).toBe(404);
    expect((await call(readPost, { params: { id: draft.id } })).status).toBe(404);
    signIn(author);
    expect((await call(readPost, { params: { id: draft.id } })).status).toBe(200);
  });
});
