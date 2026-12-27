import { describe, expect, test } from "vitest";

import { GET as rss } from "@/app/[lang]/rss.xml/route";
import { GET as atom } from "@/app/[lang]/feed.xml/route";
import { GET as sitemap } from "@/app/sitemap.xml/route";
import { renderSitemap } from "@/lib/blog/sitemap";

import { createPage, createPost, createUser, prisma } from "./helpers/fixtures";
import { call } from "./helpers/request";

const live = () => ({ status: "PUBLISHED", publishedAt: new Date() }) as const;
const parse = (body: string, type: DOMParserSupportedType = "application/xml") => {
  // Every feed has to be well-formed: one wrong character and readers show nothing.
  const stack: string[] = [];
  for (const [, close, name, selfClosing] of body.matchAll(/<(\/?)([a-zA-Z:]+)[^>]*?(\/?)>/g)) {
    if (selfClosing) continue;
    if (close) expect(stack.pop(), type).toBe(name);
    else stack.push(name);
  }
  expect(stack).toEqual([]);
  return body;
};
const context = (lang: string) => ({ params: Promise.resolve({ lang }) });

describe("feeds", () => {
  test("have the newest posts in the language of the feed, with everything escaped", async () => {
    const author = await createUser("writer", { name: "Ann & Bob" });
    const post = await createPost(author, { ...live(), title: `<b>5 & "6"</b>\u0007` });
    await prisma.postTranslation.create({ data: { postId: post.id, locale: "id", title: "Lima", contentMdx: "x", status: "PUBLISHED" } });

    const english = parse(await (await rss(new Request("https://devlogia.test/rss.xml"), context("en"))).text());
    expect(english).toContain("<title>&lt;b&gt;5 &amp; &quot;6&quot;&lt;/b&gt;</title>");
    expect(english).toContain(`<link>https://devlogia.test/blog/${post.slug}</link>`);
    expect(english).toContain("<dc:creator>Ann &amp; Bob</dc:creator>");

    const indonesian = parse(await (await atom(new Request("https://devlogia.test/id/feed.xml"), context("id"))).text());
    expect(indonesian).toContain("<title>Lima</title>");
    expect(indonesian).toContain(`<id>https://devlogia.test/id/blog/${post.slug}</id>`);
  });

  test("answer briefly when nothing has changed", async () => {
    const first = await rss(new Request("https://devlogia.test/rss.xml"), context("id"));
    const etag = first.headers.get("etag")!;
    const again = await rss(new Request("https://devlogia.test/rss.xml", { headers: { "If-None-Match": `W/${etag}` } }), context("id"));
    if (again.status === 200) {
      // Another test published something in between.
      expect(again.headers.get("etag")).not.toBe(etag);
    } else {
      expect([again.status, await again.text()]).toEqual([304, ""]);
    }
  });
});

describe("the sitemap", () => {
  test("lists what is public, with each language a page can be read in", async () => {
    const author = await createUser("writer");
    const [plain, translated, draft] = [await createPost(author, live()), await createPost(author, live()), await createPost(author)];
    await prisma.postTranslation.create({ data: { postId: translated.id, locale: "id", title: "T", contentMdx: "x", status: "PUBLISHED" } });
    const page = await createPage(live());

    const response = await call(sitemap, { path: "/sitemap.xml" });
    expect(response.headers.get("content-type")).toContain("application/xml");
    const body = parse(response.body as string);
    const line = (address: string) => body.split("\n").find((entry) => entry.includes(`<loc>https://devlogia.test${address}</loc>`));

    expect(line(`/blog/${plain.slug}`)).not.toContain("hreflang");
    expect(line(`/id/blog/${plain.slug}`)).toBeUndefined();
    expect(line(`/id/blog/${translated.slug}`)).toContain(`hreflang="en" href="https://devlogia.test/blog/${translated.slug}"`);
    expect(line(`/${page.slug}`)).toBeDefined();
    expect(line("/id/blog/tags")).toBeDefined();
    expect(body).not.toContain(draft.slug);
    expect((await call(sitemap, { path: "/sitemap.xml?part=900" })).status).toBe(404);
  });

  test("is split when there are more addresses than a file may have", () => {
    const entries = ["/a", "/b", "/c"].map((path) => ({ path, locales: ["en"] as const }));
    expect(renderSitemap(entries, undefined, 2)).toContain("<loc>https://devlogia.test/sitemap.xml?part=2</loc>");
    expect(renderSitemap(entries, 1, 2)).toContain("/b</loc>");
    expect(renderSitemap(entries, 2, 2)).not.toContain("/b</loc>");
    expect(renderSitemap(entries, 3, 2)).toBeNull();
  });
});
