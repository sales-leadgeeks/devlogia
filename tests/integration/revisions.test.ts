import { beforeEach, describe, expect, test } from "vitest";

import { GET as pageRevision } from "@/app/api/admin/pages/[id]/revisions/[revisionId]/route";
import { GET as pageDiff } from "@/app/api/admin/pages/[id]/revisions/diff/route";
import { GET as pageRevisions } from "@/app/api/admin/pages/[id]/revisions/route";
import { GET as postRevision } from "@/app/api/admin/posts/[id]/revisions/[revisionId]/route";
import { POST as restore } from "@/app/api/admin/posts/[id]/revisions/[revisionId]/restore/route";
import { GET as postDiff } from "@/app/api/admin/posts/[id]/revisions/diff/route";
import { GET as postRevisions } from "@/app/api/admin/posts/[id]/revisions/route";
import type { SessionUser } from "@/lib/api/handler";
import { posts } from "@/lib/cms/posts";

import { auditActions, createPage, createPost, createUser, prisma, unique } from "./helpers/fixtures";
import { call } from "./helpers/request";
import { signIn } from "./helpers/session";

let writer: SessionUser;
let editor: SessionUser;

beforeEach(async () => {
  [writer, editor] = await Promise.all([createUser("writer"), createUser("editor")]);
});

/** A post with one revision per given content, oldest first. */
async function withHistory(...contents: string[]) {
  let post = await createPost(writer);
  for (const contentMdx of contents) {
    const { row } = await posts.save({
      id: post.id,
      actor: { ...writer },
      content: { contentMdx },
      expectedUpdatedAt: post.updatedAt,
    });
    post = row;
  }
  const revisions = await prisma.postRevision.findMany({ where: { postId: post.id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  return { post, revisions };
}

describe("post revisions", () => {
  test("captures the whole post on a save", async () => {
    const { post, revisions } = await withHistory("# Body");
    expect(revisions).toHaveLength(1);
    expect(revisions[0]).toMatchObject({
      postId: post.id,
      userId: writer.id,
      reason: "manual",
      title: post.title,
      slug: post.slug,
      summary: "A summary",
      contentMdx: "# Body",
      coverUrl: null,
      seoTitle: null,
      status: "DRAFT",
      publishedAt: null,
    });
  });

  test("restoring a live post brings back the text, but links to it keep working", async () => {
    const { post, revisions } = await withHistory("# Old", "# New");
    const slug = unique("moved");
    await prisma.post.update({ where: { id: post.id }, data: { status: "PUBLISHED", publishedAt: new Date(), slug, title: "New title" } });
    signIn(editor);
    const { status } = await call(restore, { method: "POST", params: { id: post.id, revisionId: revisions[0].id }, body: {} });
    expect(status).toBe(200);
    expect(await prisma.post.findUniqueOrThrow({ where: { id: post.id } })).toMatchObject({ slug, title: post.title, contentMdx: "# Old" });
  });

  test("restores a previous post revision as a new edit", async () => {
    const { post, revisions } = await withHistory("# Old", "# New");
    signIn(writer);
    const response = await call(restore, {
      params: { id: post.id, revisionId: revisions[0].id },
      body: { expectedUpdatedAt: post.updatedAt.toISOString() },
    });
    expect(response.body.post).toMatchObject({ contentMdx: "# Old", status: "DRAFT" });
    expect(response.body.revisions.map((revision: { reason: string }) => revision.reason)).toEqual(["restore", "manual", "manual"]);
    expect((await auditActions(post.id)).at(-1)).toBe("post:restore_revision");
  });

  test("does not bring back an old status", async () => {
    const live = await createPost(writer, { status: "PUBLISHED", publishedAt: new Date(Date.now() - 1000) });
    const revision = await prisma.postRevision.create({
      data: { postId: live.id, reason: "publish", title: "Live", slug: live.slug, contentMdx: "Live", status: "PUBLISHED" },
    });
    await prisma.post.update({ where: { id: live.id }, data: { status: "DRAFT" } });
    signIn(writer);
    const response = await call(restore, { params: { id: live.id, revisionId: revision.id }, body: {} });
    expect(response.body.post).toMatchObject({ title: "Live", status: "DRAFT" });

    await prisma.post.update({ where: { id: live.id }, data: { status: "APPROVED" } });
    const reopened = await call(restore, { params: { id: live.id, revisionId: revision.id }, body: {} });
    expect(reopened.body.post.status).toBe("IN_REVIEW");
  });

  test("refuses stale restores, foreign revisions and other people's posts", async () => {
    const { post, revisions } = await withHistory("# Old", "# New");
    const other = await withHistory("# Elsewhere");
    signIn(writer);
    const stale = { expectedUpdatedAt: new Date(0).toISOString() };
    expect((await call(restore, { params: { id: post.id, revisionId: revisions[0].id }, body: stale })).status).toBe(409);
    expect((await call(restore, { params: { id: post.id, revisionId: other.revisions[0].id }, body: {} })).status).toBe(404);
    signIn(await createUser("writer"));
    expect((await call(restore, { params: { id: post.id, revisionId: revisions[0].id }, body: {} })).status).toBe(403);
    expect((await call(postRevisions, { params: { id: post.id } })).status).toBe(403);
  });

  test("lists in pages, shows one, and compares two", async () => {
    const { post, revisions } = await withHistory("a", "b", "c");
    signIn(editor);
    const params = { id: post.id };

    const first = await call(postRevisions, { params, path: "/api/x?limit=2" });
    expect(first.body.revisions.map((revision: { id: string }) => revision.id)).toEqual([revisions[2].id, revisions[1].id]);
    const rest = await call(postRevisions, { params, path: `/api/x?limit=2&cursor=${first.body.nextCursor}` });
    expect(rest.body.revisions.map((revision: { id: string }) => revision.id)).toEqual([revisions[0].id]);
    expect(rest.body.nextCursor).toBeUndefined();

    expect((await call(postRevision, { params: { ...params, revisionId: revisions[0].id } })).body.revision.contentMdx).toBe("a");
    const diff = await call(postDiff, { params, path: `/api/x?from=${revisions[0].id}&to=${revisions[2].id}` });
    expect(diff.body.stats).toEqual({ adds: 1, deletes: 1, same: 0 });

    expect((await call(postDiff, { params, path: `/api/x?from=${revisions[0].id}&to=nope` })).status).toBe(404);
    expect((await call(postDiff, { params })).status).toBe(400);
    expect((await call(postRevisions, { params: { id: "missing" } })).status).toBe(404);
    expect((await call(postRevisions, { params, path: "/api/x?limit=1000" })).status).toBe(400);
  });
});

describe("page revisions", () => {
  test("lists, shows and compares for roles that may see pages", async () => {
    const page = await createPage();
    const [older, newer] = [
      await prisma.pageRevision.create({
        data: { pageId: page.id, reason: "manual", title: "v1", slug: page.slug, contentMdx: "one", status: "DRAFT", createdAt: new Date(1000) },
      }),
      await prisma.pageRevision.create({
        data: { pageId: page.id, reason: "manual", title: "v2", slug: page.slug, contentMdx: "one\ntwo", status: "DRAFT", createdAt: new Date(2000) },
      }),
    ];
    const params = { id: page.id };
    signIn(await createUser("viewer"));
    expect((await call(pageRevisions, { params })).body.revisions.map((r: { id: string }) => r.id)).toEqual([newer.id, older.id]);
    expect((await call(pageRevision, { params: { ...params, revisionId: older.id } })).body.revision.title).toBe("v1");
    const diff = await call(pageDiff, { params, path: `/api/x?from=${older.id}&to=${newer.id}` });
    expect(diff.body.stats).toEqual({ adds: 1, deletes: 0, same: 1 });

    expect((await call(pageRevision, { params: { ...params, revisionId: "missing" } })).status).toBe(404);
    expect((await call(pageRevisions, { params: { id: "missing" } })).status).toBe(404);
    signIn(writer);
    expect((await call(pageRevisions, { params })).status).toBe(403);
  });
});
