import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { POST as searchNews } from "@/app/api/admin/news/search/route";
import { POST as pagePreview } from "@/app/api/admin/pages/[id]/preview-token/route";
import { POST as preview } from "@/app/api/mdx/preview/route";
import { verifyDraftPreviewToken } from "@/lib/cms/preview-token";

import { createPage, createUser } from "./helpers/fixtures";
import { call } from "./helpers/request";
import { signIn } from "./helpers/session";

beforeEach(async () => signIn(await createUser("admin")));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test("the preview shows what readers will see, and nothing that could run", async () => {
  const { status, body } = await call(preview, { body: { content: 'Some **bold** text\n\n<Callout title="Note">Inside</Callout>\n\n<script>alert(1)</script>' } });
  expect(status).toBe(200);
  expect(body.html).toContain("<strong>bold</strong>");
  expect(body.html).toContain("Inside");
  expect(body.html).not.toContain("<script");
});

test("a mistake in the text does not cost the rest of it", async () => {
  const { status, body } = await call(preview, { body: { content: "Text\n\n<Callout>\n\nnever closed" } });
  expect(status).toBe(200);
  expect(body.html).toContain("never closed");
});

test("a page can be shown to somebody without an account", async () => {
  const page = await createPage();
  const { status, body } = await call(pagePreview, { method: "POST", params: { id: page.id } });
  expect(status).toBe(200);
  const url = new URL(body.previewUrl, "https://devlogia.test");
  expect(url.pathname).toBe(`/preview/pages/${page.id}`);
  const token = url.searchParams.get("token")!;
  expect(verifyDraftPreviewToken(token, page.id)).toBe(true);
  // Not for another page, not for ever, and not with other content.
  expect(verifyDraftPreviewToken(token, "another")).toBe(false);
  expect(verifyDraftPreviewToken(token, page.id, new Date(Date.now() + 16 * 60_000))).toBe(false);
  expect(verifyDraftPreviewToken(`${Buffer.from(JSON.stringify({ postId: page.id, expiresAt: "2999-01-01" })).toString("base64url")}.${token.split(".")[1]}`, page.id)).toBe(false);
  expect(verifyDraftPreviewToken("nonsense", page.id)).toBe(false);
});

test("news for research come from the configured service", async () => {
  vi.stubEnv("NEWS_PROVIDER", "");
  vi.stubEnv("GNEWS_API_KEY", "");
  vi.stubEnv("NEWS_API_KEY", "");
  expect((await call(searchNews, { body: { query: "postgres" } })).status).toBe(503);

  vi.stubEnv("NEWS_PROVIDER", "gnews");
  vi.stubEnv("GNEWS_API_KEY", "key");
  vi.stubGlobal("fetch", async () =>
    Response.json({ articles: [{ title: "A release", description: "Text", url: "https://news.example/a", publishedAt: "2026-12-01T00:00:00Z", source: { name: "Example", url: "https://news.example" } }] }),
  );
  const { status, body } = await call(searchNews, { body: { query: "postgres" } });
  expect(status).toBe(200);
  expect(JSON.stringify(body)).toContain("https://news.example/a");
});
