import { expect, test } from "vitest";

import { GET as listBookmarks } from "@/app/api/bookmarks/route";

import { createPost, createUser } from "./helpers/fixtures";
import { call } from "./helpers/request";

test("guests get the posts their browser asks for, in that order, and only public ones", async () => {
  const author = await createUser("writer");
  const live = { status: "PUBLISHED", publishedAt: new Date(Date.now() - 1000) } as const;
  const [first, second, draft] = [await createPost(author, live), await createPost(author, live), await createPost(author)];

  const { status, body } = await call(listBookmarks, { path: `/api/bookmarks?ids=${second.id},${draft.id},${first.id},unknown` });
  expect(status).toBe(200);
  expect(body.bookmarks.map((entry: { postId: string }) => entry.postId)).toEqual([second.id, first.id]);
  expect(JSON.stringify(body)).not.toContain("contentMdx");
  expect((await call(listBookmarks)).body).toEqual({ bookmarks: [] });
});
