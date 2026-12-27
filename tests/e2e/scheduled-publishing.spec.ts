import { PrismaClient } from "@prisma/client";
import { expect, test } from "@playwright/test";

import { loginAsSuperadmin } from "./auth-helper";

const prisma = new PrismaClient();

test.afterAll(async () => {
  await prisma.$disconnect();
});

// UTC+7 without daylight saving time: any UTC/local mix-up moves the schedule by seven hours.
test.use({ timezoneId: "Asia/Jakarta" });

function tomorrowInJakarta() {
  const date = new Date(Date.now() + 24 * 60 * 60 * 1000 + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return { local: `${date}T09:30`, utc: `${date}T02:30:00.000Z` };
}

test.describe("Scheduled publishing", () => {
  test("schedules in the author's timezone, publishes once when due", async ({ page, request }) => {
    await loginAsSuperadmin(page);

    const timestamp = Date.now();
    const title = `Scheduled Post ${timestamp}`;
    const slug = `scheduled-post-${timestamp}`;
    const schedule = tomorrowInJakarta();

    await page.goto("/admin/posts/new");
    await page.getByLabel("Title", { exact: true }).fill(title);
    await page.getByLabel("Slug").fill(slug);
    await page.getByLabel("Summary").fill("Scheduled for future publication");
    await page.getByLabel("Content", { exact: true }).fill("## Written ahead of time\n\nPublished by the scheduled worker.");
    await page.getByRole("button", { name: "Schedule", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Schedule this post" });
    await dialog.getByLabel("Publish at").fill(schedule.local);
    await expect(page.getByTestId("schedule-timezone")).toHaveText("Asia/Jakarta (GMT+7)");
    await dialog.getByRole("checkbox", { name: /without a review/i }).check();
    await dialog.getByRole("button", { name: "Confirm schedule" }).click();

    // The stored instant is the author's wall-clock time, and the field still shows it.
    await expect
      .poll(async () => {
        const row = await prisma.post.findUnique({ where: { slug } });
        return row && { status: row.status, publishedAt: row.publishedAt?.toISOString() };
      })
      .toEqual({ status: "SCHEDULED", publishedAt: schedule.utc });
    await expect(page.getByTestId("post-status")).toHaveText("Scheduled");

    const post = await prisma.post.findUniqueOrThrow({ where: { slug } });
    await page.goto(`/admin/posts/${post.id}`);
    await page.getByRole("button", { name: "Reschedule" }).click();
    await expect(page.getByLabel("Publish at")).toHaveValue(schedule.local);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Reschedule" })).toBeFocused();

    // Not public yet. This visit also caches a 404 that publishing has to clear.
    const before = await page.goto(`/blog/${slug}`);
    expect(before?.status()).toBe(404);

    // Make the post due instead of waiting for the clock.
    await prisma.post.update({ where: { id: post.id }, data: { publishedAt: new Date(Date.now() - 1000) } });

    const runWorker = () =>
      request.post("/api/cron/publish-scheduled", {
        headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` },
      });

    const first = await runWorker();
    expect(first.status()).toBe(200);
    expect((await first.json()).summary.published).toBeGreaterThanOrEqual(1);

    const after = await page.goto(`/blog/${slug}`);
    expect(after?.status()).toBe(200);
    await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Written ahead of time" })).toBeVisible();

    // A second run must not publish, audit or announce the post again.
    expect((await runWorker()).status()).toBe(200);
    expect((await prisma.post.findUniqueOrThrow({ where: { slug } })).status).toBe("PUBLISHED");
    expect(await prisma.auditLog.count({ where: { action: "post:publish", targetId: post.id } })).toBe(1);
    expect(
      await prisma.outboxEvent.count({
        where: { eventType: "post.published", payload: { path: "$.id", equals: post.id } },
      }),
    ).toBe(1);
  });

  test("the worker endpoint rejects a missing or wrong secret", async ({ request }) => {
    expect((await request.post("/api/cron/publish-scheduled")).status()).toBe(401);
    const wrong = await request.post("/api/cron/publish-scheduled", {
      headers: { Authorization: "Bearer not-the-secret" },
    });
    expect(wrong.status()).toBe(401);
  });
});
