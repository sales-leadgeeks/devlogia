import { expect, test } from "@playwright/test";

import { loginAsSuperadmin } from "./auth-helper";
import { expectSaved, publishWithoutReview } from "./helpers";

const ONE_BY_ONE_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADElEQVQImWMwTpsJAAICATMDms/iAAAAAElFTkSuQmCC";

test("admin can upload media and publish with OG", async ({
  page,
  request,
}) => {
  await loginAsSuperadmin(page);

  await page.goto("/admin/posts/new");
  await expect(
    page.getByRole("heading", { name: /create a new post/i }),
  ).toBeVisible();

  const timestamp = Date.now();
  const title = `Media Test ${timestamp}`;
  const slug = `media-test-${timestamp}`;
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("Slug").fill(slug);
  await page.getByLabel("Summary").fill("Testing media upload via Playwright");
  await page
    .getByLabel("Content", { exact: true })
    .fill("# Media Upload\n\nThis post verifies cover uploads and OG images.");

  await page.getByLabel("Upload a cover image").setInputFiles({
    name: "cover.png",
    mimeType: "image/png",
    buffer: Buffer.from(ONE_BY_ONE_PNG_BASE64, "base64"),
  });

  await expect(page.getByText("Cover image updated.")).toBeVisible();
  await expect(page.getByLabel("Cover image URL")).toHaveValue(/\/uploads\//);

  // The file did not exist when the app was built, so this also proves runtime uploads are served.
  const coverUrl = await page.getByLabel("Cover image URL").inputValue();
  const served = await request.get(coverUrl);
  expect(served.status()).toBe(200);
  expect(served.headers()["content-type"]).toBe("image/png");
  await expectSaved(page);

  await publishWithoutReview(page);
  await expectSaved(page);

  await page.goto(`/blog/${slug}`);
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
  await expect(page.getByRole("heading", { name: title })).toBeVisible({ timeout: 45_000 });

  const preview = new URL((await page.locator('meta[property="og:image"]').getAttribute("content"))!);
  expect(preview.pathname).toBe("/api/og");
  const ogResponse = await request.get(preview.pathname + preview.search, { timeout: 60_000 });
  expect(ogResponse.status()).toBe(200);
  expect(ogResponse.headers()["content-type"]).toContain("image/png");
});
