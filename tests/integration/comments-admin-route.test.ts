import { beforeEach, describe, expect, test } from "vitest";

import { DELETE, PATCH } from "@/app/api/admin/comments/[id]/route";
import { GET } from "@/app/api/admin/comments/route";

import { createComment, createPost, createUser, prisma, unique } from "./helpers/fixtures";
import { call } from "./helpers/request";
import { signIn } from "./helpers/session";

describe("/api/admin/comments", () => {
  beforeEach(async () => signIn(await createUser("admin")));
  const commentOn = async (title: string) =>
    createComment((await createPost(await createUser("writer"), { title })).id, { status: "PENDING" });

  test("GET lists comments for authenticated admin", async () => {
    const title = unique("Test Post");
    const comment = await commentOn(title);
    const { status, body } = await call(GET, { path: `/api/admin/comments?q=${encodeURIComponent(title)}` });
    expect(status).toBe(200);
    expect(body.comments).toHaveLength(1);
    expect(body.comments[0]).toMatchObject({ id: comment.id, status: "PENDING", post: { title } });
  });

  test("PATCH updates comment status", async () => {
    const { id } = await commentOn("Post");
    const response = await call(PATCH, { method: "PATCH", params: { id }, body: { status: "APPROVED" } });
    expect(response).toMatchObject({ status: 200, body: { comment: { id, status: "APPROVED" } } });
    expect((await prisma.comment.findUniqueOrThrow({ where: { id } })).status).toBe("APPROVED");
  });

  test("DELETE removes comment", async () => {
    const { id } = await commentOn("Post");
    expect((await call(DELETE, { method: "DELETE", params: { id } })).status).toBe(200);
    expect(await prisma.comment.findUnique({ where: { id } })).toBeNull();
  });
});
