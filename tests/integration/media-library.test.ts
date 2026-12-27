import { randomUUID } from "node:crypto";
import { describe, expect, test } from "vitest";

import { GET as listMediaRoute } from "@/app/api/admin/media/route";
import { findUsedMedia, listMedia } from "@/lib/cms/media";

import { createPage, createPost, createUser, prisma, unique } from "./helpers/fixtures";
import { call } from "./helpers/request";
import { signIn } from "./helpers/session";

const createAsset = (data: { path?: string; ownerId?: string; alt?: string; mimeType?: string; createdAt?: Date } = {}) => {
  const path = data.path ?? `uploads/2026-01-01/${randomUUID()}.png`;
  return prisma.media.create({
    data: { mimeType: "image/png", sizeBytes: 10, checksum: "0".repeat(64), ...data, path, publicUrl: `/${path}` },
  });
};

describe("media usage detection", () => {
  test("detects media reused in post covers, post content, and page content", async () => {
    const author = await createUser("writer");
    const [cover, social, content, page, avatar, translation, unused] = await Promise.all(Array.from({ length: 7 }, () => createAsset()));
    await createPost(author, { coverUrl: cover.publicUrl });
    await createPost(author, { ogImageUrl: social.publicUrl });
    await createPost(author, { contentMdx: `Text\n\n![Image](${content.publicUrl})` });
    await createPage({ contentMdx: `![Image](${page.publicUrl})` });
    await prisma.user.update({ where: { id: author.id }, data: { avatarUrl: avatar.publicUrl } });

    const { id: postId } = await createPost(author);
    await prisma.postTranslation.create({ data: { postId, locale: "id", title: "Judul", contentMdx: `![Gambar](${translation.publicUrl})` } });

    const used = await findUsedMedia([cover, social, content, page, avatar, translation, unused]);
    expect([...used].sort()).toEqual([cover, social, content, page, avatar, translation].map(({ id }) => id).sort());
  });

  test("a name of common words does not count as used because a post has these words", async () => {
    const author = await createUser("writer");
    const folder = unique("uploads/legacy");
    const [shown, similar] = [await createAsset({ path: `${folder}/architecture.png` }), await createAsset({ path: `${folder}/architecture-overview.png` })];
    await createPost(author, { contentMdx: `An architecture overview: ![x](${shown.publicUrl})` });

    expect([...(await findUsedMedia([shown, similar]))]).toEqual([shown.id]);
  });

  test("finds short names as well", async () => {
    const folder = unique("uploads/legacy");
    const [shown, unused] = [await createAsset({ path: `${folder}/a.png` }), await createAsset({ path: `${folder}/b.png` })];
    await createPost(await createUser("writer"), { contentMdx: `![x](${shown.publicUrl})` });
    expect([...(await findUsedMedia([shown, unused]))]).toEqual([shown.id]);
  });
});

describe("the media library", () => {
  test("pages through the files of a person, the newest first", async () => {
    const owner = await createUser("writer");
    const createdAt = new Date("2026-02-01T00:00:00Z");
    const files = [];
    for (let index = 0; index < 5; index += 1) {
      files.push(await createAsset({ ownerId: owner.id, createdAt }));
    }
    const first = await listMedia({ ownerId: owner.id, limit: 3 });
    const second = await listMedia({ ownerId: owner.id, limit: 3, cursor: first.nextCursor });
    expect(second.nextCursor).toBeNull();
    expect([...first.media, ...second.media].map(({ id }) => id).sort()).toEqual(files.map(({ id }) => id).sort());
  });

  test("searches, filters images and shows writers their own files only", async () => {
    const [writer, other] = [await createUser("writer"), await createUser("writer")];
    const alt = unique("sunset");
    const mine = await createAsset({ ownerId: writer.id, alt });
    const document = await createAsset({ ownerId: writer.id, alt, mimeType: "application/pdf" });
    const theirs = await createAsset({ ownerId: other.id, alt });
    const list = async (query: string) =>
      (await call(listMediaRoute, { path: `/api/admin/media?q=${alt}${query}` })).body.media.map((item: { id: string }) => item.id).sort();

    signIn(writer);
    expect(await list("")).toEqual([mine.id, document.id].sort());
    expect(await list("&type=image")).toEqual([mine.id]);
    signIn(await createUser("editor"));
    expect(await list("")).toEqual([mine.id, document.id, theirs.id].sort());
    expect((await call(listMediaRoute, { path: "/api/admin/media?limit=1000" })).status).toBe(400);
  });
});
