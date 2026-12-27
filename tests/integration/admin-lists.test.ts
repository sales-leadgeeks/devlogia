import { describe, expect, test } from "vitest";

import { GET as listMembers } from "@/app/api/workspaces/[id]/members/route";
import { GET as listPagesRoute } from "@/app/api/admin/pages/route";
import { GET as listPostsRoute } from "@/app/api/admin/posts/route";
import { GET as listUsersRoute } from "@/app/api/admin/users/route";
import { GET as publicPages } from "@/app/api/pages/route";
import { GET as publicPosts } from "@/app/api/posts/route";
import { listAuditLog } from "@/lib/admin/audit";

import { createPage, createPost, createUser, prisma, unique } from "./helpers/fixtures";
import { call } from "./helpers/request";
import { signIn } from "./helpers/session";

type Handler = Parameters<typeof call>[0];

/** Follows the cursors to the end. */
async function collect(handler: Handler, path: string, key: string, params?: Record<string, unknown>) {
  const ids: string[] = [];
  let cursor: string | null = null;
  do {
    const query = new URLSearchParams({ limit: "2", ...(cursor ? { cursor } : {}) });
    const { status, body } = await call(handler, { path: `${path}${path.includes("?") ? "&" : "?"}${query}`, params });
    expect(status).toBe(200);
    expect(body[key].length).toBeLessThanOrEqual(2);
    ids.push(...body[key].map((row: { id: string }) => row.id));
    cursor = body.nextCursor;
  } while (cursor && ids.length < 50);
  return ids;
}

const idsOf = (rows: ReadonlyArray<{ id: string }>) => rows.map(({ id }) => id).sort();

describe("lists of the console", () => {
  test("posts: every page once, by title or address, without the texts, own posts for writers", async () => {
    const [writer, other] = [await createUser("writer"), await createUser("writer")];
    const word = unique("orchid");
    const mine = [await createPost(writer, { title: word }), await createPost(writer, { slug: word }), await createPost(writer, { title: `The ${word}` })];
    const theirs = await createPost(other, { title: `Also ${word}` });

    signIn(writer);
    expect((await collect(listPostsRoute, `/api/admin/posts?q=${word}`, "posts")).sort()).toEqual(idsOf(mine));
    signIn(await createUser("editor"));
    expect((await collect(listPostsRoute, `/api/admin/posts?q=${word}`, "posts")).sort()).toEqual(idsOf([...mine, theirs]));
    expect((await call(listPostsRoute, { path: `/api/admin/posts?q=${word}` })).body.posts[0]).not.toHaveProperty("contentMdx");
  });

  test("pages and users page and search as well", async () => {
    const word = unique("fern");
    const pages = [await createPage({ title: word }), await createPage({ title: `${word} 2` }), await createPage({ slug: word })];
    const users = [await createUser("viewer", { name: word }), await createUser("viewer", { email: `${word}@devlogia.test` }), await createUser("viewer", { name: `${word} 3` })];

    signIn(await createUser("superadmin"));
    expect((await collect(listPagesRoute, `/api/admin/pages?q=${word}`, "pages")).sort()).toEqual(idsOf(pages));
    expect((await collect(listUsersRoute, `/api/admin/users?q=${word}`, "users")).sort()).toEqual(idsOf(users));
  });

  test("members of a workspace", async () => {
    const owner = await createUser("admin");
    const tenant = await prisma.tenant.create({ data: { name: unique("Tenant"), slug: unique("tenant") } });
    const people = [owner, await createUser("writer"), await createUser("writer")];
    const workspace = await prisma.workspace.create({
      data: { tenantId: tenant.id, name: "Team", slug: unique("team"), createdBy: owner.id, members: { create: people.map(({ id }) => ({ userId: id })) } },
      include: { members: true },
    });
    signIn(owner);
    const ids = await collect(listMembers, `/api/workspaces/${workspace.id}/members`, "members", { id: workspace.id });
    expect(ids.sort()).toEqual(idsOf(workspace.members));
  });

  test("the audit trail shows every action but no page views, by area, person or target", async () => {
    const user = await createUser("admin");
    const targetId = unique("target");
    const actions = ["post:submit_review", "auth:lockout", "webhook:replay", "settings:update"];
    await prisma.auditLog.createMany({ data: [...actions, "telemetry:page-view"].map((action) => ({ action, targetId, userId: user.id })) });

    const list = async (options: Partial<Parameters<typeof listAuditLog>[0]>) =>
      (await listAuditLog({ limit: 50, ...options })).entries.map(({ action }) => action).sort();
    expect(await list({ search: targetId })).toEqual([...actions].sort());
    expect(await list({ search: user.email })).toEqual([...actions].sort());
    expect(await list({ search: targetId, area: "auth" })).toEqual(["auth:lockout"]);
  });
});

describe("public lists", () => {
  test("page through published content and nothing else", async () => {
    const author = await createUser("writer");
    // Newer than what other tests create, so these come first.
    const at = (seconds: number) => ({ status: "PUBLISHED", publishedAt: new Date(Date.now() - seconds * 10) }) as const;
    const posts = [await createPost(author, at(1)), await createPost(author, at(2)), await createPost(author, at(3))];
    const draft = await createPost(author);
    const page = await createPage({ status: "PUBLISHED", publishedAt: new Date(Date.now() - 1000) });

    const seen = await collect(publicPosts, "/api/posts", "posts");
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen).toEqual(expect.arrayContaining(idsOf(posts)));
    expect(seen).not.toContain(draft.id);
    expect(await collect(publicPages, "/api/pages", "pages")).toContain(page.id);
    expect((await call(publicPosts, { path: "/api/posts?limit=101" })).status).toBe(400);
  });
});
