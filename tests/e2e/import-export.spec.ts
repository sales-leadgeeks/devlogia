import { expect, test } from "@playwright/test";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { loginAsSuperadmin } from "./helpers";

test("an archive is checked, imported and read, and the export has it again", async ({ page }) => {
  const slug = `imported-${Date.now()}`;
  const picture = await readFile(path.resolve("public/og-default.png"));
  const archive = zipSync({
    [`posts/${slug}.md`]: strToU8(`---\ntitle: Imported ${slug}\nslug: ${slug}\ndate: 2021-03-04\ntags: [archive]\n---\n\nFrom {{ another }} system.\n\n![A picture](../img/a.png)\n`),
    "img/a.png": new Uint8Array(picture),
  });

  await loginAsSuperadmin(page);
  await page.goto("/admin/import");
  await page.getByRole("radio", { name: "Markdown files" }).check();
  await page.getByLabel("File", { exact: true }).setInputFiles({ name: "old-blog.zip", mimeType: "application/zip", buffer: Buffer.from(archive) });
  await page.getByRole("button", { name: "Upload and check" }).click();

  await expect(page.getByRole("heading", { level: 1, name: "old-blog.zip" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "1 entry found" })).toBeVisible();
  await expect(page.getByText("Contains characters that mean something else here")).toBeVisible();
  expect((await page.request.get(`/blog/${slug}`)).status()).toBe(404);

  await page.getByRole("button", { name: "Start import" }).click();
  await expect(page.getByRole("status").filter({ hasText: "1 created" })).toBeVisible();
  await expect(page.getByRole("link", { name: `Imported ${slug}` })).toBeVisible();

  await page.goto(`/blog/${slug}`);
  await expect(page.getByText("From {{ another }} system.")).toBeVisible();
  await expect(page.getByRole("article").first().getByText("March 4, 2021").first()).toBeVisible();
  const image = page.getByRole("img", { name: "A picture" });
  await image.scrollIntoViewIfNeeded();
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0);

  await page.goto("/admin/import");
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download with pictures" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^devlogia-export-.*\.zip$/);
  const files = unzipSync(new Uint8Array(await readFile(await file.path())));
  const text = strFromU8(files[`posts/${slug}.md`]);
  expect(text).toContain(`title: Imported ${slug}`);
  const picturePath = /\((\.\.\/media\/[^)]+)\)/.exec(text)![1];
  expect(files[path.posix.join("posts", picturePath)].byteLength).toBeGreaterThan(100);
});
