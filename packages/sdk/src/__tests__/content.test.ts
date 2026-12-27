import { expect, test, vi } from "vitest";

import { DevlogiaSDK } from "../index";

test("all() asks for the next page only when it is needed", async () => {
  const pages: Record<string, unknown> = {
    "": { posts: [{ id: "1" }, { id: "2" }], nextCursor: "next" },
    next: { posts: [{ id: "3" }], nextCursor: null },
  };
  const fetcher = vi.fn(async (url: URL | string | Request) => Response.json(pages[new URL(String(url)).searchParams.get("cursor") ?? ""]));
  const { posts } = new DevlogiaSDK({ baseUrl: "https://blog.example.com", fetcher: fetcher as typeof fetch });

  const first = await posts.all().next();
  expect([first.value?.id, fetcher.mock.calls.length]).toEqual(["1", 1]);

  const ids: string[] = [];
  for await (const { id } of posts.all()) {
    ids.push(id);
  }
  expect(ids).toEqual(["1", "2", "3"]);
});

test("identifiers cannot change the address", async () => {
  const fetcher = vi.fn<(url: URL | string | Request) => Promise<Response>>(async () => Response.json({ post: {} }));
  await new DevlogiaSDK({ baseUrl: "https://blog.example.com", fetcher: fetcher as typeof fetch }).posts.get("../admin?x=1");
  expect(String(fetcher.mock.calls[0][0])).toBe("https://blog.example.com/api/posts/..%2Fadmin%3Fx%3D1");
});
