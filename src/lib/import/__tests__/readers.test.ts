import { strToU8, zipSync } from "fflate";
import { describe, expect, test } from "vitest";

import { htmlToMarkdown, toMdx } from "@/lib/markdown/convert";
import { readGhost } from "@/lib/import/ghost";
import { imageUrls, replaceImages } from "@/lib/import/links";
import { readMarkdown } from "@/lib/import/markdown";
import { readWordPress } from "@/lib/import/wordpress";

const cdata = (text: string) => `<![CDATA[${text}]]>`;

type Fields = { id: string; title?: string; slug?: string; type?: string; status?: string; content?: string; extra?: string; date?: string; link?: string };

const item = ({ id, title = `Post ${id}`, slug = `post-${id}`, type = "post", status = "publish", content = "<p>Text</p>", extra = "", date = "2020-05-01 10:00:00", link }: Fields) => `
<item>
  <title>${cdata(title)}</title>
  <link>${link ?? `https://old.example/2020/05/${slug}/`}</link>
  <dc:creator>${cdata("ann")}</dc:creator>
  <content:encoded>${cdata(content)}</content:encoded>
  <excerpt:encoded>${cdata("")}</excerpt:encoded>
  <wp:post_id>${id}</wp:post_id>
  <wp:post_date_gmt>${cdata(date)}</wp:post_date_gmt>
  <wp:post_name>${cdata(slug)}</wp:post_name>
  <wp:status>${cdata(status)}</wp:status>
  <wp:post_type>${cdata(type)}</wp:post_type>
  <wp:post_password>${cdata("")}</wp:post_password>
  ${extra}
</item>`;

const wxr = (...items: string[]) => `<?xml version="1.0" encoding="UTF-8" ?>
<rss version="2.0" xmlns:excerpt="http://wordpress.org/export/1.2/excerpt/" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:wp="http://wordpress.org/export/1.2/">
<channel>
  <title>Old blog</title><link>https://old.example</link><language>id-ID</language>
  <wp:wxr_version>1.2</wp:wxr_version>
  <wp:base_blog_url>https://old.example</wp:base_blog_url>
  <wp:author><wp:author_login>${cdata("ann")}</wp:author_login><wp:author_email>${cdata("Ann@Example.com")}</wp:author_email></wp:author>
  ${items.join("\n")}
</channel></rss>`;

const comment = (id: string, parent: string, approved = "1", type = "comment") => `
<wp:comment><wp:comment_id>${id}</wp:comment_id><wp:comment_author>${cdata("Budi")}</wp:comment_author><wp:comment_author_email>budi@example.com</wp:comment_author_email>
<wp:comment_date_gmt>${cdata("2020-05-02 10:00:00")}</wp:comment_date_gmt><wp:comment_content>${cdata("Nice &amp; <b>short</b>")}</wp:comment_content>
<wp:comment_approved>${cdata(approved)}</wp:comment_approved><wp:comment_type>${cdata(type)}</wp:comment_type><wp:comment_parent>${parent}</wp:comment_parent></wp:comment>`;

describe("WordPress", () => {
  test("reads posts and pages with everything that belongs to them", async () => {
    const { siteUrl, entries, notes } = await readWordPress(
      wxr(
        item({
          id: "1",
          title: "It&#8217;s &amp; here",
          slug: "first",
          content: '<!-- wp:paragraph --><p>See <a href="http://www.old.example/2020/05/second">the second</a>.</p><!-- /wp:paragraph --><!-- wp:image --><figure><img src="https://old.example/wp-content/a-300x200.png" alt="A"/></figure><!-- /wp:image -->',
          extra: `<category domain="category" nicename="uncategorized">${cdata("Uncategorized")}</category><category domain="post_tag" nicename="next-js">${cdata("Next.js")}</category>
            <wp:postmeta><wp:meta_key>_thumbnail_id</wp:meta_key><wp:meta_value>${cdata("9")}</wp:meta_value></wp:postmeta>
            <wp:postmeta><wp:meta_key>_yoast_wpseo_title</wp:meta_key><wp:meta_value>${cdata("%%title%% %%sitename%%")}</wp:meta_value></wp:postmeta>
            <wp:postmeta><wp:meta_key>_yoast_wpseo_metadesc</wp:meta_key><wp:meta_value>${cdata("For search")}</wp:meta_value></wp:postmeta>
            ${comment("5", "0")}${comment("6", "5")}${comment("7", "0", "spam")}${comment("8", "0", "1", "pingback")}`,
        }),
        item({ id: "2", slug: "second", status: "draft", date: "0000-00-00 00:00:00" }),
        item({ id: "3", type: "page", slug: "about" }),
        item({ id: "4", status: "trash" }),
        item({ id: "7", type: "product" }),
        item({ id: "9", type: "attachment", extra: `<wp:attachment_url>${cdata("https://old.example/wp-content/cover.jpg")}</wp:attachment_url>` }),
      ),
    );

    expect(siteUrl).toBe("https://old.example");
    expect(entries.map(({ kind, slug, isPublished }) => [kind, slug, isPublished])).toEqual([
      ["POST", "first", true],
      ["POST", "second", false],
      ["PAGE", "about", true],
    ]);
    expect(entries[0]).toMatchObject({
      key: "wordpress:old.example:1",
      title: "It’s & here",
      publishedAt: "2020-05-01T10:00:00.000Z",
      tags: ["Next.js"],
      coverUrl: "https://old.example/wp-content/cover.jpg",
      seoTitle: null,
      seoDescription: "For search",
      authorEmail: "ann@example.com",
      locale: "id",
      contentMdx: "See [the second](/blog/second).\n\n![A](https://old.example/wp-content/a-300x200.png)",
    });
    expect(entries[0].comments).toMatchObject([
      { id: "5", parentId: null, name: "Budi", text: "Nice & short" },
      { id: "6", parentId: "5" },
    ]);
    expect(notes).toEqual(["Left out, because this site has nothing like it: product (1)."]);
  });

  test("understands texts of the old editor", async () => {
    const content = [
      "First paragraph\nwith a second line.",
      '[caption id="x" width="300"]<img src="https://old.example/b.png" alt="B" /> The caption[/caption]',
      '[code language="php"]if ($a < 1) { echo "<b>"; }\n\nreturn;[/code]',
      '[contact-form-7 id="1"]',
      '<iframe src="https://www.youtube.com/embed/abc"></iframe>',
      "A [word] in brackets.",
    ].join("\n\n");
    const [entry] = (await readWordPress(wxr(item({ id: "1", content })))).entries;
    expect(entry.contentMdx).toContain("First paragraph\\\nwith a second line.");
    expect(entry.contentMdx).toContain("![B](https://old.example/b.png)");
    expect(entry.contentMdx).toContain("The caption");
    expect(entry.contentMdx).toContain('```php\nif ($a < 1) { echo "<b>"; }\n\nreturn;\n```');
    expect(entry.contentMdx).toContain("[Open on youtube.com](https://www.youtube.com/embed/abc)");
    expect(entry.notes).toEqual([
      "Embedded content became a link: youtube.com.",
      "Contains shortcodes of WordPress that mean nothing here: contact-form-7.",
    ]);
  });

  test("what was protected, private or planned becomes a draft", async () => {
    const { entries } = await readWordPress(
      wxr(
        item({ id: "1" }).replace(`<wp:post_password>${cdata("")}`, `<wp:post_password>${cdata("secret")}`),
        item({ id: "2", status: "private" }),
        item({ id: "3", status: "future", date: "2999-01-01 00:00:00" }),
        item({ id: "4", title: "", content: "", slug: "" }),
      ),
    );
    expect(entries.map(({ isPublished }) => isPublished)).toEqual([false, false, false, false]);
    expect(entries.map(({ notes }) => notes.length)).toEqual([1, 1, 1, 2]);
    expect(entries[3]).toMatchObject({ title: "Untitled", slug: "untitled" });
  });

  test.each([
    ["another XML file", '<rss version="2.0"><channel><title>Feed</title></channel></rss>'],
    ["a file with entities", '<!DOCTYPE rss [<!ENTITY a "b">]><rss></rss>'],
    ["no XML", "hello"],
  ])("refuses %s", async (_, source) => {
    await expect(readWordPress(source)).rejects.toThrow(/WordPress/);
  });
});

describe("Ghost", () => {
  const post = (fields: object) => ({ id: "1", uuid: "u-1", title: "One", slug: "one", html: "<p>Text</p>", status: "published", published_at: "2021-01-02T03:04:05.000Z", visibility: "public", ...fields });
  const file = (posts: object[], data: object = {}) => JSON.stringify({ db: [{ meta: { version: "5.0.0" }, data: { posts, ...data } }] });

  test("reads posts, pages, tags, authors and search texts", async () => {
    const { entries } = await readGhost(
      file(
        [
          post({ html: '<p><a href="__GHOST_URL__/two/">two</a></p><img src="__GHOST_URL__/content/images/a.png">', feature_image: "__GHOST_URL__/content/c.jpg", custom_excerpt: "Short" }),
          post({ id: "2", uuid: "u-2", slug: "two", type: "page" }),
          post({ id: "3", uuid: "u-3", slug: "three", visibility: "members" }),
          post({ id: "4", uuid: "u-4", slug: "four", status: "draft", published_at: null }),
        ],
        {
          posts_meta: [{ post_id: "1", meta_title: "For search", meta_description: null }],
          tags: [{ id: "t1", name: "News" }, { id: "t2", name: "#internal" }, { id: "t3", name: "Life" }],
          posts_tags: [{ post_id: "1", tag_id: "t3", sort_order: 1 }, { post_id: "1", tag_id: "t1", sort_order: 0 }, { post_id: "1", tag_id: "t2", sort_order: 2 }],
          users: [{ id: "a1", email: "Ann@example.com" }],
          posts_authors: [{ post_id: "1", author_id: "a1", sort_order: 0 }],
        },
      ),
      "https://ghost.example/",
    );
    expect(entries[0]).toMatchObject({
      kind: "POST",
      key: "ghost:u-1",
      summary: "Short",
      coverUrl: "https://ghost.example/content/c.jpg",
      seoTitle: "For search",
      tags: ["News", "Life"],
      authorEmail: "ann@example.com",
      contentMdx: "[two](/two)\n\n![](https://ghost.example/content/images/a.png)",
    });
    expect(entries.map(({ kind, isPublished }) => [kind, isPublished])).toEqual([["POST", true], ["PAGE", true], ["POST", false], ["POST", false]]);
    expect(entries[2].notes).toEqual(["It was for members only, so it becomes a draft."]);
  });

  test("says when the address of the old site is needed", async () => {
    const withPicture = file([post({ html: '<img src="__GHOST_URL__/a.png">' })]);
    // A second import would skip what is there, so the first one must not leave broken pictures behind.
    await expect(readGhost(withPicture, null)).rejects.toThrow(/address of the old site/);
    expect((await readGhost(withPicture, "https://old.example.com/")).entries[0].contentMdx).toContain("https://old.example.com/a.png");
  });

  test("refuses other files", async () => {
    await expect(readGhost("{", null)).rejects.toThrow(/not complete/);
    await expect(readGhost('{"posts": []}', null)).rejects.toThrow(/not an export of Ghost/);
  });
});

describe("Markdown", () => {
  const zip = (files: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)])));
  const read = (files: Record<string, string>) => readMarkdown(zip(files), "site.zip");

  test("reads the lines at the top the way common tools write them", async () => {
    const { entries, files } = await read({
      "content/posts/2020-05-01-hello.md": '---\ntitle: "Hello: world"\ntags: [a, b]\ncategories: c, d\ndescription: Short\ncover:\n  image: /img/c.png\n---\n\n![x](../img/x.png) ![y](missing.png)\n',
      "content/img/x.png": "x",
      "static/img/c.png": "c",
      "static/unused.png": "u",
      "content/posts/draft/index.md": "---\ndraft: true\n---\n# From the heading\n\nText",
      "content/pages/about.md": "About us",
      "README.md": "# Not a post",
      "__MACOSX/content/._a.md": "junk",
    });
    expect(entries).toHaveLength(3);
    expect(entries.find(({ slug }) => slug === "hello")).toMatchObject({
      title: "Hello: world",
      publishedAt: "2020-05-01T00:00:00.000Z",
      isPublished: true,
      tags: ["a", "b", "c", "d"],
      summary: "Short",
      coverUrl: "import:static/img/c.png",
      contentMdx: "![x](import:content/img/x.png) ![y](missing.png)",
      notes: ["Pictures that are not in the archive: missing.png."],
    });
    expect(entries.find(({ slug }) => slug === "draft")).toMatchObject({ title: "From the heading", isPublished: false });
    expect(entries.find(({ slug }) => slug === "about")).toMatchObject({ kind: "PAGE", title: "about" });
    expect(files.map(({ path }) => path).sort()).toEqual(["content/img/x.png", "static/img/c.png"]);
  });

  test("keeps valid text exactly and repairs what would break here", async () => {
    const valid = '# Title\n\n<Callout type="info">Hi</Callout>\n\n| a | b |\n|---|---|\n| 1 | 2 |';
    expect(toMdx(valid)).toEqual({ contentMdx: valid, notes: [] });

    const broken = toMdx("Use { name and <br> or a < b.\n\n```js\nconst a = { b: 1 };\n```\n\n- [x] done");
    expect(broken.notes).toHaveLength(1);
    expect(toMdx(broken.contentMdx)).toEqual({ contentMdx: broken.contentMdx, notes: [] });
    expect(broken.contentMdx).toContain("Use \\{ name and");
    expect(broken.contentMdx).toContain("const a = { b: 1 };");
    expect(broken.contentMdx).toContain("- [x] done");
  });

  test("a file whose first lines cannot be read becomes a draft: they may have said so", async () => {
    const [entry] = (await readMarkdown(Buffer.from("---\ntitle: Internal: never said\ndraft: true\n---\nNot for readers."), "layoffs.md")).entries;
    expect(entry).toMatchObject({ isPublished: false, notes: [expect.stringContaining("so it becomes a draft")] });
  });

  test("backslashes inside braces stay", async () => {
    const { contentMdx } = toMdx('Use {"a\\"b"} here.');
    expect(contentMdx).toBe('Use \\{"a\\\\"b"\\} here.');
    // Reading it again changes nothing, so it is valid and means the same.
    expect(toMdx(contentMdx)).toEqual({ contentMdx, notes: [] });
  });

  test("what would vanish without a trace stays as text, and missing components are named", async () => {
    const { contentMdx, notes } = toMdx(
      'import Chart from "./chart";\nimport { a, b } from "./c";\n\nHello {{ user.name }} and {a < b}. {/* a comment */}\n\n`{{ code }}`\n\n<Chart data={[1]}>Legend</Chart>\n\n<Callout>Known</Callout>',
    );
    expect(contentMdx).toContain("Hello \\{\\{ user.name \\}\\} and \\{a \\< b\\}.");
    expect(contentMdx).toContain("`{{ code }}`");
    expect(contentMdx).not.toContain("import Chart");
    expect(notes).toEqual([expect.stringContaining("Compare the result"), expect.stringContaining("do not exist here: Chart.")]);
    expect(toMdx(contentMdx).contentMdx).toBe(contentMdx);
  });

  test("reads a single file, and refuses what is none", async () => {
    expect((await readMarkdown(strToU8("---\ntitle: One\n---\nText"), "one.md")).entries).toMatchObject([{ slug: "one", title: "One" }]);
    await expect(readMarkdown(strToU8("x"), "a.docx")).rejects.toThrow(/Markdown/);
    await expect(read({ "a.txt": "x" })).rejects.toThrow(/no Markdown files/);
    await expect(readMarkdown(new Uint8Array([0x50, 0x4b, 1, 2, 3]), "a.zip")).rejects.toThrow(/damaged/);
    expect((await read({ "a.md": "---\ntitle: [\n---\nText" })).entries[0].notes[0]).toMatch(/could not be read/);
    expect((await read({ "a.md": "---\na: &a [x]\nb: [*a, *a]\n---\nText" })).entries[0].notes[0]).toMatch(/could not be read/);
  });

  test("the same file has the same key, a different one does not", async () => {
    const key = async (text: string) => (await read({ "a.md": text })).entries[0].key;
    expect(await key("# One")).toBe(await key("# One\n\nMore text"));
    expect(await key("# One")).not.toBe(await key("# Two"));
  });
});

test("HTML that people paste becomes Markdown that is safe here", async () => {
  const html = "<h2>A {b}</h2><script>alert(1)</script><table><tr><th>x</th></tr><tr><td>1</td></tr></table><p>1 &lt; 2 <del>no</del></p><ul><li>a<ul><li>b</li></ul></li></ul>";
  const markdown = htmlToMarkdown(html);
  expect(toMdx(markdown).notes).toEqual([]);
  expect(markdown).not.toContain("alert");
  expect(markdown).toContain("| x |");
  expect(markdown).toContain("~~no~~");
  expect(markdown).toContain("- a\n  - b");
});

test("finds and replaces pictures in both notations", async () => {
  const text = '![a \\] b](one.png "Title") <img alt="x" src="two.png" /> ![](<three four.png>) [link](one.png)';
  expect(imageUrls(text)).toEqual(["one.png", "two.png", "three four.png"]);
  const replaced = replaceImages(text, new Map([["one.png", "/1.png"], ["two.png", "/2.png"], ["three four.png", "/3.png"]]));
  expect(replaced).toBe('![a \\] b](/1.png "Title") <img alt="x" src="/2.png" /> ![](/3.png) [link](one.png)');
});

describe("texts that no program would write", () => {
  const post = (id: string, content: string) => `<item><title>Post ${id}</title><link>https://old.example.com/${id}</link><wp:post_id>${id}</wp:post_id><wp:post_name>post-${id}</wp:post_name><wp:status>publish</wp:status><wp:post_type>post</wp:post_type><wp:post_date_gmt>2020-01-01 00:00:00</wp:post_date_gmt><content:encoded><![CDATA[${content}]]></content:encoded></item>`;
  const file = (...items: string[]) =>
    `<?xml version="1.0"?><rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:wp="http://wordpress.org/export/1.2/"><channel><title>x</title><link>https://old.example.com</link><wp:wxr_version>1.2</wp:wxr_version>${items.join("")}</channel></rss>`;

  test("become drafts with their bare text, and the others are read as always", async () => {
    const started = performance.now();
    const { entries } = await readWordPress(
      file(post("1", "<p>Fine</p>"), post("2", `${"<a>".repeat(5_000)}Lost link in C:\\*new*`), post("3", `${"<div>".repeat(20_000)}Deep${"</div>".repeat(20_000)}`), post("4", `<p>${"*a".repeat(20_000)}</p>`)),
    );
    expect(performance.now() - started).toBeLessThan(5_000);
    expect(entries.map(({ isPublished }) => isPublished)).toEqual([true, false, false, false]);
    expect(entries[1].contentMdx).toBe("Lost link in C:\\\\\\*new\\*");
    expect(entries[2].contentMdx).toBe("Deep");
    expect(entries.slice(1, 3).every(({ notes }) => notes[0].startsWith("Its elements are nested"))).toBe(true);
    expect(entries[3].notes[0]).toMatch(/too long or too complicated/);
    const [markdown] = (await readMarkdown(strToU8("*a".repeat(40_000)), "a.md")).entries;
    expect(markdown).toMatchObject({ isPublished: false, notes: [expect.stringContaining("too complicated")] });
  });

  test("a large file leaves room for other requests", async () => {
    const paragraph = '<p>The quick <strong>brown</strong> fox <a href="https://example.com/a">jumps</a> over the lazy dog.</p><ul><li>one</li><li>two</li></ul>';
    const source = file(...Array.from({ length: 150 }, (_, index) => post(String(index + 1), paragraph.repeat(20))));
    let longest = 0;
    let last = performance.now();
    const timer = setInterval(() => {
      longest = Math.max(longest, performance.now() - last);
      last = performance.now();
    }, 5);
    const { entries } = await readWordPress(source);
    clearInterval(timer);
    expect(entries).toHaveLength(150);
    expect(longest).toBeLessThan(400);
  });
});
