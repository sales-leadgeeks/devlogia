import { expect, test, type Page } from "@playwright/test";

import { createPostViaApi, loginAsSuperadmin, uniquePostName } from "./helpers";

/** Everything the browser blocked because of the policy, and every uncaught error. */
function watch(page: Page) {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (/Content Security Policy|Refused to/i.test(message.text())) {
      problems.push(`${page.url()}: ${message.text()}`);
    }
  });
  page.on("pageerror", (error) => problems.push(`${page.url()}: ${error.message}`));
  return problems;
}

test("every main page works under the production policy", async ({ page }) => {
  test.setTimeout(120_000);
  const problems = watch(page);
  for (const path of ["/", "/blog", "/blog/saved", "/blog/tags", "/blog/archive", "/blog/series", "/search", "/search?q=a", "/subscribe", "/subscribe/confirm", "/unsubscribe/replies", "/unsubscribe/newsletter", "/contact", "/about", "/privacy", "/terms", "/cookies", "/api-docs", "/offline", "/developers", "/developers/playground", "/admin/login"]) {
    const response = await page.goto(path, { waitUntil: "load" });
    expect(response?.status(), path).toBe(200);
    await expect(page.locator("h1").first()).toBeVisible();
  }

  await loginAsSuperadmin(page);
  const paths = ["dashboard", "posts/new", "pages", "reviews", "comments", "media", "topics", "insights", "analytics", "api-keys", "webhooks", "users", "audit", "settings", "account"];
  for (const path of paths) {
    const response = await page.goto(`/admin/${path}`, { waitUntil: "load" });
    const policy = response?.headers()["content-security-policy"] ?? "";
    expect(policy, path).toMatch(/script-src 'self' 'nonce-[^']+' 'sha256-/);
    expect(policy, path).not.toMatch(/script-src[^;]*unsafe/);
    await expect(page.locator("main")).toBeVisible();
  }
  // Navigation inside the app loads further scripts.
  await page.getByRole("link", { name: "Posts", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Posts" })).toBeVisible();
  expect(problems).toEqual([]);
});

test("the nonce changes with every response and is not taken from the client", async ({ request }) => {
  const nonceOf = async (headers = {}) => {
    const response = await request.get("/admin/login", { headers });
    const [, nonce] = /'nonce-([^']+)'/.exec(response.headers()["content-security-policy"])!;
    expect(await response.text()).toContain(`nonce="${nonce}"`);
    return nonce;
  };
  const nonces = [await nonceOf(), await nonceOf(), await nonceOf({ "content-security-policy": "script-src 'nonce-evil'" })];
  expect(new Set(nonces).size).toBe(3);
  expect(nonces).not.toContain("evil");
});

test("injected markup does not run, not even where inline scripts are allowed", async ({ page }) => {
  await loginAsSuperadmin(page);
  const title = `${uniquePostName("Injection")} </script><script>window.pwned = 1</script>`;
  const post = await createPostViaApi(page, {
    title,
    slug: `injection-${Date.now()}`,
    summary: "</script><script>window.pwned = 2</script>",
    contentMdx: "Hello <img src=\"x\" onerror=\"window.pwned = 3\" />\n\n<script>window.pwned = 4</script>",
    status: "PUBLISHED",
  });
  for (const path of [`/blog/${post.slug}`, "/blog", `/admin/posts/${post.id}`]) {
    await page.goto(path);
    await expect(page.locator("h1").first()).toBeVisible();
    expect(await page.evaluate(() => (window as { pwned?: number }).pwned)).toBeUndefined();
    // An event handler that slipped through everything else would still not run.
    await page.evaluate(() => document.body.insertAdjacentHTML("beforeend", "<img src=x onerror='window.pwned = 5'>"));
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => (window as { pwned?: number }).pwned)).toBeUndefined();
  }
});

test("code samples run without access to the site", async ({ page }) => {
  await loginAsSuperadmin(page);
  const sample = [
    "const read = (work) => { try { return String(work()); } catch (error) { return error.name; } };",
    "console.log('sum', 1 + 1);",
    "console.log('cookies', read(() => document.cookie));",
    "console.log('storage', read(() => localStorage.length));",
    "await fetch('/api/admin/users').then(() => console.log('network open'), () => console.log('network closed'));",
  ].join("\n");
  const post = await createPostViaApi(page, {
    title: uniquePostName("Sandbox"),
    slug: `sandbox-${Date.now()}`,
    summary: "Runs code.",
    contentMdx: `## Sample\n\n\`\`\`js\n${sample}\n\`\`\`\n\n\`\`\`js\nwhile (true) {}\n\`\`\``,
    status: "PUBLISHED",
  });
  await page.goto(`/blog/${post.slug}`);
  await page.getByRole("button", { name: "Run code" }).first().click();
  const output = page.getByRole("status").filter({ hasText: "Output" });
  await expect(output).toContainText("sum 2");
  await expect(output).toContainText("cookies ReferenceError");
  await expect(output).toContainText("storage ReferenceError");
  await expect(output).toContainText("network closed");

  await page.getByRole("button", { name: "Run code" }).last().click();
  await expect(page.getByText("Stopped after 3 seconds")).toBeVisible({ timeout: 10_000 });
});

test("other websites cannot send requests in the name of a visitor", async ({ page, request }) => {
  await loginAsSuperadmin(page);
  const cookie = (await page.context().cookies()).map(({ name, value }) => `${name}=${value}`).join("; ");
  const post = (origin: string) =>
    request.patch("/api/account", { headers: { cookie, origin }, data: { name: "Owner" } });
  expect((await post("https://evil.example")).status()).toBe(403);
  expect((await post("http://127.0.0.1:3001")).status()).toBe(200);
});
