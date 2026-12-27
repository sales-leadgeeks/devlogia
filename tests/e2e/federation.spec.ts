import { expect, test } from "@playwright/test";

import { loginAsSuperadmin } from "./helpers";

test("articles of other sites are shown, without links that could do harm", async ({ page }) => {
  await loginAsSuperadmin(page);
  await page.goto("/admin/federation");
  await expect(page.getByRole("link", { name: "An article of the neighbour" })).toHaveAttribute("href", "https://neighbour.example/hello");
  await expect(page.getByText("A dangerous link")).toBeVisible();
  await expect(page.getByRole("link", { name: "A dangerous link" })).toHaveCount(0);
});

test("the job sends the public articles to the index", async ({ request }) => {
  const response = await request.post("/api/cron/federation", { headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` } });
  expect(response.status()).toBe(200);
  expect(JSON.stringify(await response.json())).toMatch(/"sent":\d+/);
});
