import { describe, expect, test } from "vitest";

import { GET, POST } from "@/app/api/posts/[id]/comments/route";

import { createComment, createPost, createUser } from "./helpers/fixtures";
import { call } from "./helpers/request";

const livePost = async () =>
  createPost(await createUser("writer"), { status: "PUBLISHED", publishedAt: new Date(Date.now() - 60_000) });

describe("/api/posts/[id]/comments", () => {
  test("GET returns list of approved comments", async () => {
    const { id } = await livePost();
    await createComment(id, { authorName: "Alice", status: "APPROVED" });
    await createComment(id, { authorName: "Mallory", status: "SPAM" });
    await createComment(id, { authorName: "Nobody yet", status: "PENDING" });

    const { status, body } = await call(GET, { params: { id } });
    expect(status).toBe(200);
    expect(body.comments.map((comment: { authorName: string }) => comment.authorName)).toEqual(["Alice"]);
  });

  test("POST validates authorName, authorEmail, and content", async () => {
    const { id } = await livePost();
    const valid = { authorName: "Bob", authorEmail: "bob@test.com", content: "Awesome post!" };
    for (const [field, value] of [["authorName", ""], ["authorEmail", "nope"], ["content", "  "]] as const) {
      const response = await call(POST, { params: { id }, body: { ...valid, [field]: value } });
      expect(response).toMatchObject({ status: 400, body: { issues: [{ path: field }] } });
    }
    // Accepted, but it has to be approved before anybody sees it.
    expect(await call(POST, { params: { id }, body: valid })).toMatchObject({ status: 202, body: { status: "pending" } });
  });
});
