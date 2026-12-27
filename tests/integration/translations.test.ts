import { beforeEach, describe, expect, test } from "vitest";

import { GET as listRoute } from "@/app/api/admin/posts/[id]/translations/route";
import { DELETE as deleteRoute, GET as getRoute, PUT as putRoute } from "@/app/api/admin/posts/[id]/translations/[locale]/route";
import { PATCH as patchPost } from "@/app/api/admin/posts/[id]/route";
import { GET as readBookmarks } from "@/app/api/bookmarks/route";
import { originalHash } from "@/lib/cms/translations";

import { auditActions, createPost, createUser, prisma } from "./helpers/fixtures";
import { cacheCalls } from "./helpers/next";
import { call } from "./helpers/request";
import { signIn, signOut } from "./helpers/session";

type User = Awaited<ReturnType<typeof createUser>>;
type Post = Awaited<ReturnType<typeof createPost>>;

const content = { title: "Halo dunia", summary: "", contentMdx: "Isi artikel.", seoTitle: "", seoDescription: "" };

let writer: User;
let editor: User;
let post: Post;

beforeEach(async () => {
  [writer, editor] = [await createUser("writer"), await createUser("editor")];
  post = await createPost(writer, { status: "PUBLISHED", publishedAt: new Date(), title: "Hello world" });
});

const params = (locale = "id") => ({ params: { id: post.id, locale } });
const put = (user: User, body: Record<string, unknown> = {}, locale?: string) => {
  signIn(user);
  return call(putRoute, {
    ...params(locale),
    method: "PUT",
    body: { ...content, sourceHash: originalHash(post), expectedUpdatedAt: null, ...body },
  });
};
const version = (response: { body: { translation: { updatedAt: string } } }) => ({ expectedUpdatedAt: response.body.translation.updatedAt });
const actions = async () => (await auditActions(post.id)).filter((action) => action.startsWith("post:translation"));

describe("a translation", () => {
  test("goes from the writer through a review to the readers", async () => {
    const created = await put(writer);
    expect(created.body.translation).toMatchObject({ status: "DRAFT", summary: null, wordCount: 2, editorId: writer.id });
    expect(cacheCalls).toEqual([]);

    expect((await put(writer, { ...version(created), action: "publish" })).status).toBe(403);
    const submitted = await put(writer, { ...version(created), action: "submit" });
    expect(submitted.body.translation.status).toBe("IN_REVIEW");

    const published = await put(editor, { ...version(submitted), action: "publish" });
    expect(published.body.translation).toMatchObject({ status: "PUBLISHED", editorId: writer.id, publishedAt: expect.any(String) });
    expect(cacheCalls).toContain(`/id/blog/${post.slug}`);
    // Other systems hear about the page that readers see.
    const [event] = (await prisma.outboxEvent.findMany({ where: { eventType: "post.updated" } })).map(({ payload }) => payload as Record<string, unknown>).filter(({ id }) => id === post.id);
    expect(event).toMatchObject({ locale: "id", url: expect.stringMatching(new RegExp(`/blog/${post.slug}$`)), changedAt: expect.stringMatching(/Z$/) });

    // Now it is live, and the writer cannot change what readers see.
    expect((await put(writer, { ...version(published), title: "Diam-diam" })).status).toBe(403);
    expect((await put(editor, { ...version(published), action: "unpublish" })).body.translation.status).toBe("DRAFT");
    expect(await actions()).toEqual(["create", "submit", "publish", "unpublish"].map((step) => `post:translation_${step}`));
  });

  test("cannot be approved by the person who changed it last", async () => {
    const submitted = await put(writer, { action: "submit" });
    const changed = await put(editor, { ...version(submitted), title: "Halo semua" });
    expect(changed.body.translation.editorId).toBe(editor.id);
    expect((await put(editor, { ...version(changed), title: "Halo semua", action: "publish" })).status).toBe(409);
    // Changing and approving in one request is the same thing.
    expect((await put(await createUser("editor"), { ...version(changed), title: "Halo kawan", action: "publish" })).status).toBe(409);
    expect((await put(await createUser("editor"), { ...version(changed), title: "Halo semua", action: "publish" })).status).toBe(200);
  });

  test("administrators can skip the review, but have to say so", async () => {
    const admin = await createUser("admin");
    const refused = await put(admin, { action: "publish" });
    expect(refused).toMatchObject({ status: 409, body: { overrideRequired: true } });
    expect(await prisma.postTranslation.count({ where: { postId: post.id } })).toBe(0);
    expect((await put(admin, { action: "publish", override: true })).status).toBe(200);
    const entry = await prisma.auditLog.findFirstOrThrow({ where: { targetId: post.id, action: "post:translation_publish" } });
    expect(entry.meta).toMatchObject({ locale: "id", override: true });
  });

  test("nobody overwrites somebody else's changes", async () => {
    const created = await put(writer);
    expect((await put(editor)).status).toBe(409);
    const results = await Promise.all([
      put(writer, { ...version(created), title: "Versi satu" }),
      put(writer, { ...version(created), title: "Versi dua" }),
    ]);
    expect(results.map(({ status }) => status).sort()).toEqual([200, 409]);
  });

  test("is marked when the original changes, but not when only its tags do", async () => {
    await put(writer);
    const isOutdated = async () => (await call(listRoute, { params: { id: post.id } })).body.translations;
    expect(await isOutdated()).toEqual([{ locale: "id", status: "DRAFT", isOutdated: false }]);
    await prisma.post.update({ where: { id: post.id }, data: { coverUrl: "/uploads/a.png" } });
    expect(await isOutdated()).toEqual([{ locale: "id", status: "DRAFT", isOutdated: false }]);
    await prisma.post.update({ where: { id: post.id }, data: { contentMdx: "New text" } });
    expect(await isOutdated()).toEqual([{ locale: "id", status: "DRAFT", isOutdated: true }]);
  });

  test("a post and its translation are never in the same language", async () => {
    expect((await put(writer, {}, "en")).status).toBe(404);
    expect((await put(writer, {}, "fr")).status).toBe(400);
    await put(writer);
    signIn(editor);
    const { title, slug, contentMdx, updatedAt } = await prisma.post.findUniqueOrThrow({ where: { id: post.id } });
    const change = { title, slug, contentMdx, expectedUpdatedAt: updatedAt.toISOString(), locale: "id" };
    const refused = await call(patchPost, { method: "PATCH", params: { id: post.id }, body: change });
    expect([refused.status, refused.body.error]).toEqual([409, expect.stringContaining("translation into this language")]);

    expect((await call(deleteRoute, { ...params(), method: "DELETE" })).status).toBe(200);
    expect((await call(patchPost, { method: "PATCH", params: { id: post.id }, body: change })).body.post.locale).toBe("id");
    expect((await call(getRoute, params("en"))).body).toMatchObject({ original: { locale: "id" }, translation: null });
  });

  test("belongs to those who may work on the post", async () => {
    await put(writer);
    const stranger = await createUser("writer");
    expect((await put(stranger)).status).toBe(404);
    expect((await call(getRoute, params())).status).toBe(404);
    expect((await call(deleteRoute, { ...params(), method: "DELETE" })).status).toBe(404);
    const viewer = await createUser("viewer");
    signIn(viewer);
    expect((await call(getRoute, params())).status).toBe(200);
    expect((await put(viewer)).status).toBe(403);
    signOut();
    for (const request of [call(getRoute, params()), call(listRoute, { params: { id: post.id } }), call(deleteRoute, { ...params(), method: "DELETE" })]) {
      expect((await request).status).toBe(401);
    }
    signIn(editor);
    expect((await call(getRoute, { params: { id: "nope", locale: "id" } })).status).toBe(404);
  });
});

test("the reading list shows the titles in the language of the reader", async () => {
  const writer = await createUser("writer");
  const post = await createPost(writer, { title: "Good morning", status: "PUBLISHED", publishedAt: new Date(Date.now() - 60_000) });
  await prisma.postTranslation.create({
    data: { postId: post.id, locale: "id", title: "Selamat pagi", summary: "Ringkas", contentMdx: "Teks", status: "PUBLISHED", sourceHash: "x" },
  });
  const titles = async (path: string) => (await call(readBookmarks, { path })).body.bookmarks.map((entry: { post: { title: string } }) => entry.post.title);

  signOut();
  expect(await titles(`/api/bookmarks?ids=${post.id}&locale=id`)).toEqual(["Selamat pagi"]);
  expect(await titles(`/api/bookmarks?ids=${post.id}`)).toEqual(["Good morning"]);
  signIn(writer);
  await prisma.bookmark.create({ data: { userId: writer.id, postId: post.id } });
  const [bookmark] = (await call(readBookmarks, { path: "/api/bookmarks?locale=id" })).body.bookmarks;
  expect(bookmark.post).toMatchObject({ title: "Selamat pagi", summary: "Ringkas" });
  expect(bookmark.post).not.toHaveProperty("translations");
});
