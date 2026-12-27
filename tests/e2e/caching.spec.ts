import { expect, test } from "@playwright/test";

import { createPostViaApi, loginAsSuperadmin, uniquePostName } from "./helpers";

test("cached pages show every change at once", async ({ page }) => {
  await loginAsSuperadmin(page);
  const title = uniquePostName("Fresh");
  const slug = `fresh-${Date.now()}`;
  const tag = `tag-${slug}`;
  const post = await createPostViaApi(page, { title, slug, contentMdx: "First text.", status: "PUBLISHED", tags: [tag] });
  const url = `/blog/${slug}`;
  const text = async (path: string) => (await page.request.get(path)).text();
  const save = async (changes: object) => {
    const { post: current } = await (await page.request.get(`/api/admin/posts/${post.id}`)).json();
    const response = await page.request.patch(`/api/admin/posts/${post.id}`, {
      data: { title: current.title, slug, contentMdx: current.contentMdx, expectedUpdatedAt: current.updatedAt, ...changes },
    });
    expect(response.status()).toBe(200);
  };

  // The second visit comes from the cache.
  for (const path of [url, url, `/blog/tags/${tag}`, "/blog", "/"]) {
    expect(await text(path), path).toContain(title);
  }
  // Another test that publishes something at this moment empties the cache for everybody.
  await expect.poll(async () => (await page.request.get(url)).headers()["x-nextjs-cache"]).toBe("HIT");

  await save({ title: `${title} Edited`, contentMdx: "Second text." });
  expect(await text(url)).toContain("Second text.");
  for (const path of [`/blog/tags/${tag}`, "/blog", "/"]) {
    expect(await text(path), path).toContain(`${title} Edited`);
  }

  await save({ action: "unpublish" });
  expect((await page.request.get(url)).status()).toBe(404);
  expect((await page.request.get(`/blog/tags/${tag}`)).status()).toBe(404);
  expect(await text("/blog")).not.toContain(title);
});

test("files that keep their name are not cached for good", async ({ page }) => {
  const image = await page.request.get("/og-default.png");
  expect(image.headers()["cache-control"]).toBe("public, max-age=3600, stale-while-revalidate=86400");

  await page.goto("/blog");
  const script = await page.locator('script[src*="/_next/static/"]').first().getAttribute("src");
  expect((await page.request.get(script!)).headers()["cache-control"]).toContain("immutable");
});

test("a picture is made smaller once, not for every visitor", async ({ page }) => {
  const address = `/_next/image?url=${encodeURIComponent("/og-default.png")}&w=640&q=75`;
  const cacheState = async () => {
    const response = await page.request.get(address, { headers: { Accept: "image/webp" } });
    expect(response.status()).toBe(200);
    return response.headers()["x-nextjs-cache"];
  };
  await cacheState();
  await expect.poll(cacheState).toBe("HIT");
});
