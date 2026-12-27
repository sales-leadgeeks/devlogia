import { describe, expect, test } from "vitest";

import { PATCH as updateAccount } from "@/app/api/account/route";
import { GET as readPost, PATCH as updatePost } from "@/app/api/admin/posts/[id]/route";
import { POST as createPostRoute } from "@/app/api/admin/posts/route";
import { DELETE as deleteSeries, PATCH as updateSeries } from "@/app/api/admin/series/[id]/route";
import { GET as listSeries } from "@/app/api/admin/series/route";

import { auditActions, createPost, createUser, prisma, unique } from "./helpers/fixtures";
import { cacheCalls } from "./helpers/next";
import { call } from "./helpers/request";
import { signIn, signOut } from "./helpers/session";

const createSeries = (title = unique("Series")) => prisma.series.create({ data: { title, slug: title.toLowerCase() } });

/** Saves like the editor does: with the whole text and the version it is based on. */
async function save(id: string, changes: object) {
  const { title, slug, contentMdx, updatedAt } = await prisma.post.findUniqueOrThrow({ where: { id } });
  return call(updatePost, {
    method: "PATCH",
    params: { id },
    body: { title, slug, contentMdx, expectedUpdatedAt: updatedAt.toISOString(), ...changes },
  });
}

describe("a post in a series", () => {
  test("joins a series by its title, which starts a new one or finds the existing one", async () => {
    const writer = await createUser("writer");
    signIn(writer);
    const title = unique("Deep Dive");

    const first = await call(createPostRoute, { body: { title: "Part one", slug: unique("part"), contentMdx: "Text", series: { title, position: 1 } } });
    expect(first.status).toBe(201);
    const second = await createPost(writer);
    const joined = await save(second.id, { series: { title: ` ${title.toUpperCase()} `, position: 2 } });
    expect(joined.body.post).toMatchObject({ series: { title }, seriesPosition: 2 });

    const series = await prisma.series.findMany({ where: { title }, include: { posts: true } });
    expect(series).toHaveLength(1);
    expect(series[0].posts).toHaveLength(2);
  });

  test("a name with a sign is another series, and a changed address does not start a second one", async () => {
    const writer = await createUser("writer");
    signIn(writer);
    const join = async (title: string) => (await save((await createPost(writer)).id, { series: { title } })).body.post.seriesId as string;
    const base = unique("Learn C");
    const sharp = await join(`${base}#`);
    expect(await join(`${base}++`)).not.toBe(sharp);
    await prisma.series.update({ where: { id: sharp }, data: { slug: unique("short") } });
    expect(await join(`${base}#`)).toBe(sharp);
  });

  test("a change of the series counts as a change, sending the same one does not", async () => {
    const writer = await createUser("writer");
    signIn(writer);
    const post = await createPost(writer);
    const title = unique("Series");

    const joined = (await save(post.id, { series: { title, position: 1 } })).body.post;
    expect((await save(post.id, { series: { title, position: 1 } })).body.post.updatedAt).toBe(joined.updatedAt);
    expect((await save(post.id, { series: { title, position: 3 } })).body.post.seriesPosition).toBe(3);
    expect((await save(post.id, { title: "Other fields" })).body.post.seriesPosition).toBe(3);

    await save(post.id, { series: null });
    expect((await call(readPost, { params: { id: post.id } })).body.post).toMatchObject({ series: null, seriesPosition: null });
  });

  test("refuses invalid positions and titles", async () => {
    const writer = await createUser("writer");
    signIn(writer);
    const post = await createPost(writer);
    for (const series of [{ title: "x" }, { title: "Fine", position: 0 }, { title: "Fine", position: 1.5 }, "text"]) {
      expect((await save(post.id, { series })).status).toBe(400);
    }
  });
});

describe("managing series", () => {
  test("editors rename and delete, and the posts survive", async () => {
    const editor = await createUser("editor");
    signIn(editor);
    const series = await createSeries();
    const post = await createPost(editor, { seriesId: series.id, seriesPosition: 1 });
    const slug = unique("renamed");

    const renamed = await call(updateSeries, { method: "PATCH", params: { id: series.id }, body: { title: "Renamed", slug, description: "" } });
    expect(renamed.body.series).toMatchObject({ title: "Renamed", slug, description: null });
    expect((await call(listSeries)).body.series).toContainEqual({ id: series.id, slug, title: "Renamed", description: null, postCount: 1 });

    expect((await call(deleteSeries, { method: "DELETE", params: { id: series.id } })).status).toBe(200);
    expect(await prisma.post.findUnique({ where: { id: post.id } })).toMatchObject({ seriesId: null });
    expect(cacheCalls).toEqual(["tag:content", "tag:content"]);
    expect(await auditActions(series.id)).toEqual(["series:update", "series:delete"]);
  });

  test("an address is used once, and has to be an address", async () => {
    signIn(await createUser("editor"));
    const [first, second] = [await createSeries(), await createSeries()];
    const rename = (slug: string) => call(updateSeries, { method: "PATCH", params: { id: first.id }, body: { slug } });
    expect((await rename(second.slug)).status).toBe(409);
    for (const slug of ["", "Two Words", "a/b", "-a"]) {
      expect((await rename(slug)).status).toBe(400);
    }
  });

  test("answers 401, 403 and 404", async () => {
    const series = await createSeries();
    const remove = (id: string) => call(deleteSeries, { method: "DELETE", params: { id } });
    signOut();
    expect((await remove(series.id)).status).toBe(401);
    expect((await call(listSeries)).status).toBe(401);
    signIn(await createUser("writer"));
    expect((await remove(series.id)).status).toBe(403);
    expect((await call(updateSeries, { method: "PATCH", params: { id: series.id }, body: {} })).status).toBe(403);
    expect((await call(listSeries)).status).toBe(200);
    signIn(await createUser("editor"));
    expect((await remove("missing")).status).toBe(404);
  });
});

describe("the author page of an account", () => {
  const saveProfile = (body: object) => call(updateAccount, { method: "PATCH", body });

  test("stores what was sent, keeps the rest, and empty text removes a value", async () => {
    const user = await createUser("writer", { name: "Ann" });
    signIn(user);
    const slug = unique("ann");
    const saved = await saveProfile({ slug, bio: "Writes.", websiteUrl: "https://ann.example", avatarUrl: "/uploads/a.png" });
    expect(saved.body.account).toEqual({
      id: user.id, email: user.email, name: "Ann", slug, bio: "Writes.", avatarUrl: "/uploads/a.png", websiteUrl: "https://ann.example",
    });
    expect((await saveProfile({ bio: "" })).body.account).toMatchObject({ slug, bio: null, name: "Ann" });
    expect(cacheCalls).toContain("tag:content");
  });

  test("an address belongs to one person", async () => {
    const slug = unique("taken");
    await createUser("writer", { slug });
    const user = await createUser("writer");
    signIn(user);
    const { status, body } = await saveProfile({ slug });
    expect(status).toBe(409);
    expect(body.error).toMatch(/Somebody else/);
  });

  test("refuses scripts and other addresses that are not web pages", async () => {
    signIn(await createUser("writer"));
    for (const body of [
      { websiteUrl: "javascript:alert(1)" },
      { websiteUrl: "example.com" },
      { avatarUrl: "javascript:alert(1)" },
      { avatarUrl: "//evil.example/a.png" },
      { avatarUrl: "http://example.com/a.png" },
      { slug: "Two Words" },
      { slug: "ab" },
      { bio: "x".repeat(501) },
    ]) {
      expect((await saveProfile(body)).status, JSON.stringify(body)).toBe(400);
    }
  });
});
