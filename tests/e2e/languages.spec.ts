import { expect, test } from "@playwright/test";

import { createPostViaApi, loginAsSuperadmin, uniquePostName } from "./helpers";

test("an article is translated, published and read in both languages", async ({ page, browser }) => {
  await loginAsSuperadmin(page);
  const title = uniquePostName("Bilingual Post");
  const post = await createPostViaApi(page, { title, slug: `bilingual-${Date.now()}`, contentMdx: "Good morning.", status: "PUBLISHED" });
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(`/id/blog/${post.slug}`);
  await expect(visitor.getByText("Artikel ini hanya tersedia dalam English.")).toBeVisible();
  await expect(visitor.locator('link[rel="canonical"]')).toHaveAttribute("href", new RegExp(`/blog/${post.slug}$`));
  await expect(visitor.locator('link[rel="canonical"]')).not.toHaveAttribute("href", /\/id\//);

  await page.goto(`/admin/posts/${post.id}`);
  await page.getByRole("link", { name: "Translate into Bahasa Indonesia" }).click();
  await expect(page.getByRole("region", { name: "Original text" })).toContainText("Good morning.");
  await page.getByRole("button", { name: "Start with a copy" }).click();
  await page.getByLabel("Title", { exact: true }).fill("Artikel dua bahasa");
  await page.getByLabel("Content", { exact: true }).fill("Selamat pagi.");
  await page.getByRole("button", { name: "Save translation" }).click();
  await expect(page.getByTestId("translation-status")).toHaveText("Draft");
  await page.getByRole("button", { name: "Publish" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Publish anyway" }).click();
  await expect(page.getByTestId("translation-status")).toHaveText("Published");

  await visitor.goto(`/blog/${post.slug}`);
  await expect(visitor.locator('link[rel="alternate"][hreflang="id"]')).toHaveAttribute("href", new RegExp(`/id/blog/${post.slug}$`));
  await visitor.getByRole("link", { name: "Also available in Bahasa Indonesia" }).click();
  await expect(visitor.getByRole("heading", { level: 1, name: "Artikel dua bahasa" })).toBeVisible();
  await expect(visitor.locator("html")).toHaveAttribute("lang", "id");
  await expect(visitor.getByRole("article").getByText("Selamat pagi.")).toBeVisible();
  await expect(visitor.getByRole("button", { name: "Simpan artikel" })).toBeVisible();

  // The language stays while somebody moves around, and the switch keeps the page.
  await visitor.getByRole("navigation", { name: "Lokasi halaman" }).getByRole("link", { name: "Jurnal" }).click();
  await expect(visitor).toHaveURL(/\/id\/blog$/);
  await visitor.getByRole("list", { name: "Bahasa" }).getByRole("link", { name: "English" }).click();
  await expect(visitor).toHaveURL(/3001\/blog$/);
  await visitor.context().close();
});

test("every page has one address per language", async ({ request }) => {
  const redirect = async (path: string) => {
    const response = await request.get(path, { maxRedirects: 0 });
    return [response.status(), new URL(response.headers().location ?? "", "http://localhost:3001").pathname];
  };
  expect(await redirect("/en/blog/tags")).toEqual([308, "/blog/tags"]);
  expect(await redirect("/id/api-docs")).toEqual([308, "/api-docs"]);
  expect(await redirect("/api/docs")).toEqual([308, "/api-docs"]);
  for (const path of ["/rss.xml", "/id/rss.xml", "/feed.xml", "/id/feed.xml", "/sitemap.xml"]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    expect(response.headers()["content-type"], path).toContain("xml");
  }
  expect(await (await request.get("/robots.txt")).text()).toContain("/sitemap.xml");
});
