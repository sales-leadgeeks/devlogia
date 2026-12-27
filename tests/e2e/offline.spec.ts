import { expect, test, type Page } from "@playwright/test";

import { createPostViaApi, loginAsSuperadmin, uniquePostName } from "./helpers";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAIAAAACUFjqAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAFElEQVQYlWM4w8CABzGMSjNgCQMAk0ZPsSW0rLEAAAAASUVORK5CYII=";

const stored = (page: Page) =>
  page.evaluate(async () => ({
    caches: await caches.keys(),
    workers: (await navigator.serviceWorker.getRegistrations()).length,
    list: window.localStorage.getItem("devlogia-offline-articles"),
  }));

test("a saved article can be read without a connection", async ({ page, browser }) => {
  await loginAsSuperadmin(page);
  const title = uniquePostName("Offline Article");
  const media = await page.request.post("/api/uploadthing", {
    multipart: { file: { name: "red.png", mimeType: "image/png", buffer: Buffer.from(PNG, "base64") } },
  });
  const { files } = (await media.json()) as { files: Array<{ url: string }> };
  expect(files[0].url).toMatch(/^\/uploads\//);
  const post = await createPostViaApi(page, {
    title,
    slug: `offline-${Date.now()}`,
    contentMdx: `Words for the train.\n\n![A red square](${files[0].url})\n\n## Second part\n\nMore words.`,
    status: "PUBLISHED",
  });

  const context = await browser.newContext();
  const reader = await context.newPage();
  await reader.goto(`/blog/${post.slug}`);
  await expect(reader.getByRole("button", { name: "Save article" })).toBeVisible();
  // Readers who save nothing get nothing.
  expect(await stored(reader)).toEqual({ caches: [], workers: 0, list: null });

  await expect(async () => {
    await reader.getByRole("button", { name: "Save article" }).click({ timeout: 1_000 });
    await expect(reader.getByRole("button", { name: /^Saved, remove/ })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await expect.poll(async () => (await stored(reader)).workers).toBe(1);
  await reader.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));

  await context.setOffline(true);
  await reader.goto(`/blog/${post.slug}?utm_source=mail`);
  await expect(reader.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(reader.getByText("Words for the train.")).toBeVisible();
  // With its styles, its scripts and its picture.
  expect(await reader.evaluate(() => getComputedStyle(document.body).marginTop)).toBe("0px");
  await expect(reader.getByRole("button", { name: /^Saved, remove/ })).toBeVisible();
  await expect.poll(() => reader.getByRole("img", { name: "A red square" }).evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);

  // From another page of the site, by a link.
  await reader.goto("/blog/saved");
  await expect(reader.getByText("Your list could not be loaded. These articles are stored on this device:")).toBeVisible();
  await reader.getByRole("link", { name: title }).click();
  await expect(reader.getByText("Words for the train.")).toBeVisible();
  await reader.goto("/contact");
  await expect(reader.getByRole("heading", { name: "You are offline" })).toBeVisible();
  await expect(reader.getByRole("link", { name: title })).toBeVisible();

  await context.setOffline(false);
  await reader.goto("/blog/saved");
  await reader.getByRole("button", { name: /^Saved, remove/ }).click();
  await expect.poll(() => stored(reader)).toEqual({ caches: [], workers: 0, list: null });
  await context.close();
});

test("the installed app opens without a connection, whatever language somebody reads in", async ({ page, browser }) => {
  await loginAsSuperadmin(page);
  const title = uniquePostName("Luring");
  const post = await createPostViaApi(page, { title, slug: `luring-${Date.now()}`, contentMdx: "Text.", status: "PUBLISHED" });
  const context = await browser.newContext();
  const reader = await context.newPage();
  await reader.goto(`/id/blog/${post.slug}`);
  await expect(async () => {
    await reader.getByRole("button", { name: "Simpan artikel" }).click({ timeout: 1_000 });
    await expect(reader.getByRole("button", { name: /^Tersimpan/ })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await expect.poll(async () => (await stored(reader)).workers).toBe(1);
  await reader.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await context.setOffline(true);
  await reader.goto("/blog");
  await expect(reader.getByRole("link", { name: title })).toBeVisible();
  await context.close();
});

test("the site can be installed", async ({ page, request }) => {
  await page.goto("/id/blog");
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  const manifest = await (await request.get(href!)).json();
  expect(manifest).toMatchObject({ name: "Devlogia", start_url: "/blog", display: "standalone" });
  for (const { src, sizes } of manifest.icons as Array<{ src: string; sizes: string }>) {
    await page.goto(src);
    const width = await page.locator("img").evaluate((image: HTMLImageElement) => image.naturalWidth);
    expect(`${width}x${width}`).toBe(sizes);
  }
  for (const { url } of manifest.shortcuts as Array<{ url: string }>) {
    expect((await request.get(url)).status()).toBe(200);
  }
  await page.goto("/blog");
  for (const rel of ["icon", "apple-touch-icon"]) {
    expect((await request.get((await page.locator(`link[rel="${rel}"]`).getAttribute("href"))!)).ok()).toBe(true);
  }
  expect((await request.get("/sw.js")).headers()["cache-control"]).toBe("no-cache");
});
