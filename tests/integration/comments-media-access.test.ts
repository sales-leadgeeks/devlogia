import { describe, expect, test } from "vitest";

import { GET as listComments } from "@/app/api/admin/comments/route";
import { DELETE as deleteComment, PATCH as moderateComment } from "@/app/api/admin/comments/[id]/route";
import { GET as exportContent } from "@/app/api/admin/export/route";
import { GET as listMedia } from "@/app/api/admin/media/route";
import { DELETE as deleteMedia, PATCH as updateMedia } from "@/app/api/admin/media/[id]/route";

import { auditActions, createComment, createMedia, createPost, createUser, prisma } from "./helpers/fixtures";
import { call } from "./helpers/request";
import { signIn } from "./helpers/session";

describe("comments", () => {
  test("writers see and moderate the discussion on their own posts only", async () => {
    const writer = await createUser("writer");
    const mine = await createComment((await createPost(writer)).id);
    const theirs = await createComment((await createPost(await createUser("writer"))).id);
    signIn(writer);

    const list = await call(listComments);
    expect(list.body.comments.map((comment: { id: string }) => comment.id)).toEqual([mine.id]);

    const patch = (id: string) => call(moderateComment, { method: "PATCH", params: { id }, body: { status: "SPAM" } });
    expect((await patch(theirs.id)).status).toBe(403);
    expect((await patch(mine.id)).status).toBe(200);
    expect(await auditActions(mine.id)).toEqual(["comment:update_status"]);
    expect((await call(deleteComment, { method: "DELETE", params: { id: mine.id } })).status).toBe(403);
  });

  test("viewers never see commenter email addresses", async () => {
    signIn(await createUser("viewer"));
    expect((await call(listComments)).status).toBe(403);
  });

  test("editors moderate and delete any comment, with clear errors", async () => {
    const comment = await createComment((await createPost(await createUser("writer"))).id);
    signIn(await createUser("editor"));
    const params = { id: comment.id };

    expect((await call(moderateComment, { method: "PATCH", params, body: { status: "NOPE" } })).status).toBe(400);
    expect((await call(moderateComment, { method: "PATCH", params: { id: "missing" }, body: { status: "SPAM" } })).status).toBe(404);
    expect((await call(deleteComment, { method: "DELETE", params })).status).toBe(200);
    expect((await call(deleteComment, { method: "DELETE", params })).status).toBe(404);
  });
});

describe("media", () => {
  test("writers reach only their own uploads", async () => {
    const writer = await createUser("writer");
    const mine = await createMedia(writer.id);
    const theirs = await createMedia((await createUser("writer")).id);
    signIn(writer);

    const list = await call(listMedia);
    expect(list.body.media.map((asset: { id: string }) => asset.id)).toEqual([mine.id]);
    expect((await call(updateMedia, { method: "PATCH", params: { id: theirs.id }, body: { alt: "x" } })).status).toBe(403);
    expect((await call(deleteMedia, { method: "DELETE", params: { id: theirs.id } })).status).toBe(403);
    expect((await call(updateMedia, { method: "PATCH", params: { id: mine.id }, body: { alt: "Mine" } })).body.media.alt).toBe("Mine");
    expect((await call(deleteMedia, { method: "DELETE", params: { id: mine.id } })).status).toBe(200);
    expect(await prisma.media.count({ where: { id: theirs.id } })).toBe(1);
  });

  test("viewers get 403 and unknown files 404", async () => {
    signIn(await createUser("viewer"));
    expect((await call(listMedia)).status).toBe(403);
    signIn(await createUser("editor"));
    expect((await call(deleteMedia, { method: "DELETE", params: { id: "missing" } })).status).toBe(404);
  });
});

describe("full export", () => {
  test("answers 401 when signed out and 403 for the wrong role", async () => {
    expect((await call(exportContent)).status).toBe(401);
    signIn(await createUser("editor"));
    expect((await call(exportContent)).status).toBe(403);
  });

  test("gives administrators a file and records the export", async () => {
    const admin = await createUser("admin");
    signIn(admin);

    const response = await call(exportContent);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toMatch(/^attachment; filename="devlogia-backup-/);
    expect(await prisma.auditLog.count({ where: { userId: admin.id, action: "content:export" } })).toBe(1);
  });
});
