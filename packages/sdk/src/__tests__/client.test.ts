import { expect, test, vi } from "vitest";

import { DevlogiaError, DevlogiaSDK } from "../index";

function sdkWith(answer: () => Response, token?: string) {
  const fetcher = vi.fn<(url: URL | string | Request, init?: RequestInit) => Promise<Response>>(async () => answer());
  return { fetcher, sdk: new DevlogiaSDK({ baseUrl: "https://blog.example.com", token, fetcher: fetcher as typeof fetch }) };
}

test("sends the key and the query, and leaves out what is not set", async () => {
  const { sdk, fetcher } = sdkWith(() => Response.json({ posts: [], nextCursor: null }), "devlogia_sk_1");
  await sdk.posts.list({ limit: 5, cursor: undefined });
  const [url, init] = fetcher.mock.calls[0];
  expect(String(url)).toBe("https://blog.example.com/api/posts?limit=5");
  expect(new Headers(init?.headers).get("authorization")).toBe("Bearer devlogia_sk_1");
  expect(new Headers(init?.headers).has("content-type")).toBe(false);
});

test("public articles need no key", async () => {
  const { sdk, fetcher } = sdkWith(() => Response.json({ pages: [], nextCursor: null }));
  await sdk.pages.list();
  expect(new Headers(fetcher.mock.calls[0][1]?.headers).has("authorization")).toBe(false);
});

test("errors carry what the API said", async () => {
  const issues = [{ path: "title", message: "Title is required" }];
  const { sdk } = sdkWith(() => Response.json({ error: "Invalid input", code: "invalid_input", issues }, { status: 400 }));
  await expect(sdk.posts.create({})).rejects.toMatchObject({ name: "DevlogiaError", message: "Invalid input", status: 400, code: "invalid_input", issues });

  const broken = sdkWith(() => new Response("<html>Bad gateway</html>", { status: 502 }));
  await expect(broken.sdk.posts.list()).rejects.toMatchObject({ status: 502, code: "unknown" });
  await expect(broken.sdk.posts.list()).rejects.toBeInstanceOf(DevlogiaError);
});

test("an address that is not one is refused at once", () => {
  expect(() => new DevlogiaSDK({ baseUrl: "blog" })).toThrow();
});
