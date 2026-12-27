import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import sharp from "sharp";
import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

import { GET as exportRoute } from "@/app/api/admin/export/route";
import { GET as getImport, POST as act } from "@/app/api/admin/imports/[id]/route";
import { PUT as putPart } from "@/app/api/admin/imports/[id]/parts/[index]/route";
import { GET as listImports, POST as create } from "@/app/api/admin/imports/route";
import { continueImports } from "@/lib/import/run";
import { postAdapter } from "@/lib/cms/posts";
import { readMarkdown } from "@/lib/import/markdown";
import { downloadGuarded } from "@/lib/security/outbound-url";

import { auditActions, createPost, createUser, prisma, unique } from "./helpers/fixtures";
import { cacheCalls } from "./helpers/next";
import { call } from "./helpers/request";
import { signIn } from "./helpers/session";

vi.mock("@/lib/security/outbound-url", async (original) => ({
  ...(await original<typeof import("@/lib/security/outbound-url")>()),
  downloadGuarded: vi.fn(),
}));

type Files = Record<string, string | Uint8Array>;

let picture: Buffer;
let admin: Awaited<ReturnType<typeof createUser>>;

beforeAll(async () => {
  picture = await sharp({ create: { width: 40, height: 20, channels: 3, background: "teal" } }).png().toBuffer();
});
beforeEach(async () => {
  admin = await createUser("admin");
  signIn(admin);
  vi.mocked(downloadGuarded).mockReset().mockRejectedValue(new Error("not reachable"));
});

const zip = (files: Files) =>
  zipSync(Object.fromEntries(Object.entries(files).map(([name, data]) => [name, typeof data === "string" ? strToU8(data) : data])));

async function upload(bytes: Uint8Array, source = "MARKDOWN", fileName = "site.zip") {
  const { body } = await call(create, { body: { source, fileName, sizeBytes: bytes.byteLength } });
  for (let index = 0; index * body.partBytes < bytes.byteLength; index += 1) {
    const part = bytes.slice(index * body.partBytes, (index + 1) * body.partBytes);
    const request = new Request("https://devlogia.test/api", { method: "PUT", body: part as BodyInit });
    expect((await putPart(request, { params: Promise.resolve({ id: body.id, index: String(index) }) } as never)).status).toBe(200);
  }
  return body.id as string;
}
const send = (id: string, action: string, options?: object) => call(act, { params: { id }, body: { action, ...(options ? { options } : {}) } });
const rows = async (id: string, query = "") => (await call(getImport, { params: { id }, path: `/api?${query}` })).body;

async function importFiles(files: Files, options = {}) {
  const id = await upload(zip(files));
  expect((await send(id, "read")).status).toBe(200);
  expect((await send(id, "start", options)).status).toBe(200);
  const { body } = await send(id, "run");
  return { id, progress: body.import };
}

describe("an import", () => {
  test("shows everything in a trial run, and creates it only after the start", async () => {
    const [slug, other] = [unique("hello"), unique("other")];
    const id = await upload(
      zip({
        [`posts/${slug}.md`]: `---\ntitle: Hello\nslug: ${slug}\ndate: 2020-05-01\ntags: [${slug}]\nseries: Series ${slug}\nseriesPosition: 2\n---\nText ![a](../img/a.png)`,
        [`posts/${slug}.id.md`]: `---\ntitle: Halo\ntranslationOf: ${slug}\nlocale: id\nstatus: published\n---\nTeks`,
        [`posts/${other}.md`]: `---\ntitle: Draft\nslug: ${other}\ndraft: true\n---\nText`,
        "img/a.png": picture,
      }),
    );
    const read = await send(id, "read");
    expect(read.body.import).toMatchObject({ status: "READY", counts: { PENDING: 2, DONE: 0 } });
    expect(await prisma.post.count({ where: { slug } })).toBe(0);
    expect((await send(id, "read")).status).toBe(409);
    expect((await send(id, "run")).body.import.counts.DONE).toBe(0);

    await send(id, "start", { importComments: false });
    expect((await send(id, "start", {})).status).toBe(409);
    const { body } = await send(id, "run");
    expect(body.import).toMatchObject({ status: "DONE", counts: { DONE: 2, FAILED: 0 }, finishedAt: expect.any(String) });
    expect(cacheCalls).toContain(`/en/blog/${slug}`);

    const post = await prisma.post.findUniqueOrThrow({
      where: { slug },
      include: { tags: { include: { tag: true } }, translations: true, series: true, revisions: true, announcement: true },
    });
    expect(post).toMatchObject({ status: "PUBLISHED", publishedAt: new Date("2020-05-01"), authorId: admin.id, seriesPosition: 2, wordCount: 2 });
    // Subscribers never hear about it.
    expect(post.announcement).toMatchObject({ canceledAt: expect.any(Date), sentAt: null, recipients: 0 });
    expect(post.series?.title).toBe(`Series ${slug}`);
    expect(post.tags.map(({ tag }) => tag.name)).toEqual([slug]);
    expect(post.translations).toMatchObject([{ locale: "id", title: "Halo", status: "PUBLISHED" }]);
    expect(post.revisions).toHaveLength(1);
    const url = /!\[a\]\(([^)]+)\)/.exec(post.contentMdx)![1];
    expect(await prisma.media.findFirst({ where: { publicUrl: url } })).toMatchObject({ width: 40, height: 20, ownerId: admin.id });
    expect((await prisma.post.findUniqueOrThrow({ where: { slug: other } })).status).toBe("DRAFT");
    expect(await auditActions(post.id)).toEqual(["post:import"]);
    expect(await prisma.outboxEvent.count({ where: { payload: { path: "$.id", equals: post.id } } })).toBe(0);
  });

  test("can be repeated: what is here already stays as it is", async () => {
    const slug = unique("again");
    const files = { [`${slug}.md`]: `---\ntitle: Again\nslug: ${slug}\n---\nText` };
    await importFiles(files);
    await prisma.post.update({ where: { slug }, data: { title: "Edited here" } });

    const id = await upload(zip({ ...files, "new.md": `---\ntitle: New ${slug}\n---\nText` }));
    await send(id, "read");
    const { items } = await rows(id);
    expect(items.map(({ isExisting }: { isExisting: boolean }) => isExisting).sort()).toEqual([false, true]);
    await send(id, "start", {});
    expect((await send(id, "run")).body.import.counts).toMatchObject({ DONE: 1, SKIPPED: 1 });
    expect(await prisma.post.findUniqueOrThrow({ where: { slug } })).toMatchObject({ title: "Edited here" });
    expect(await prisma.post.count({ where: { slug: { startsWith: slug } } })).toBe(1);
  });

  test("two requests at the same time create nothing twice", async () => {
    const prefix = unique("race");
    const files = Object.fromEntries(Array.from({ length: 6 }, (_, index) => [`${prefix}-${index}.md`, `# ${prefix} ${index}`]));
    const id = await upload(zip(files));
    await send(id, "read");
    await send(id, "start", {});
    await Promise.all([send(id, "run"), send(id, "run"), send(id, "run")]);
    await send(id, "run");
    expect((await rows(id)).import).toMatchObject({ status: "DONE", counts: { DONE: 6 } });
    expect(await prisma.post.count({ where: { title: { startsWith: prefix } } })).toBe(6);
  });

  test("copies each picture once, prefers the original size, and names those that are gone", async () => {
    const [slug, host] = [unique("pictures"), `${unique("img")}.example`];
    vi.mocked(downloadGuarded).mockImplementation(async (url) => {
      if (url !== `https://${host}/a.png`) {
        throw new Error("404");
      }
      return { body: picture, contentType: "image/png", url: new URL(url) };
    });
    const text = `![a](https://${host}/a-300x200.png) ![b](https://${host}/gone.png)`;
    const { id } = await importFiles({
      [`${slug}-1.md`]: `---\ntitle: One ${slug}\ncover: https://${host}/gone.png\n---\n${text}`,
      [`${slug}-2.md`]: `---\ntitle: Two ${slug}\n---\n${text}`,
    });
    const posts = await prisma.post.findMany({ where: { slug: { startsWith: slug } }, orderBy: { slug: "asc" } });
    expect(posts).toHaveLength(2);
    expect(posts[0].contentMdx).toContain(`![b](https://${host}/gone.png)`);
    expect(posts[0].coverUrl).toBeNull();
    expect(posts[0].contentMdx).not.toContain("a-300x200");
    expect(posts[1].contentMdx).toBe(posts[0].contentMdx);
    expect(vi.mocked(downloadGuarded).mock.calls.map(([url]) => url)).toEqual([`https://${host}/a.png`, `https://${host}/gone.png`]);
    expect((await rows(id, "hasNotes=1")).items[0].notes).toEqual([`Pictures that could not be copied: https://${host}/gone.png.`]);
  });

  test("brings comments along as threads, and posts to their authors", async () => {
    const writer = await createUser("writer");
    const cdata = (value: string) => `<![CDATA[${value}]]>`;
    const comment = (id: number, parent: number, date: string) =>
      `<wp:comment><wp:comment_id>${id}</wp:comment_id><wp:comment_author>${cdata(`Reader ${id}`)}</wp:comment_author><wp:comment_author_email>r@example.com</wp:comment_author_email><wp:comment_date_gmt>2020-05-0${date} 10:00:00</wp:comment_date_gmt><wp:comment_content>${cdata("Hi")}</wp:comment_content><wp:comment_approved>1</wp:comment_approved><wp:comment_type></wp:comment_type><wp:comment_parent>${parent}</wp:comment_parent></wp:comment>`;
    const slug = unique("wp");
    const file = `<rss><channel><link>https://${slug}.example</link><wp:wxr_version>1.2</wp:wxr_version><wp:author><wp:author_login>w</wp:author_login><wp:author_email>${writer.email}</wp:author_email></wp:author>
      <item><title>With comments</title><dc:creator>w</dc:creator><content:encoded>${cdata("<p>Text</p>")}</content:encoded><wp:post_id>1</wp:post_id><wp:post_date_gmt>2020-05-01 10:00:00</wp:post_date_gmt><wp:post_name>${slug}</wp:post_name><wp:status>publish</wp:status><wp:post_type>post</wp:post_type>${comment(3, 2, "4")}${comment(1, 0, "2")}${comment(2, 1, "3")}</item></channel></rss>`;
    const id = await upload(strToU8(file), "WORDPRESS", "blog.xml");
    await send(id, "read");
    await send(id, "start", { keepPublished: false });
    await send(id, "run");
    const post = await prisma.post.findUniqueOrThrow({ where: { slug }, include: { comments: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] } } });
    expect(post).toMatchObject({ status: "DRAFT", authorId: writer.id });
    const [first, second, third] = post.comments;
    expect(post.comments.map(({ status, authorName }) => [status, authorName])).toEqual([1, 2, 3].map((n) => ["APPROVED", `Reader ${n}`]));
    expect([second.parentId, second.replyToId, third.parentId, third.replyToId]).toEqual([first.id, first.id, first.id, second.id]);
  });

  test("a taken address gets a number, and the report says so", async () => {
    const existing = await createPost(admin);
    const { id } = await importFiles({ "a.md": `---\ntitle: Other\nslug: ${existing.slug}\n---\nText ${existing.slug}` });
    const [item] = (await rows(id)).items;
    expect(item.notes[0]).toMatch(new RegExp(`^The address /blog/${existing.slug} was taken`));
    expect((await prisma.post.findUniqueOrThrow({ where: { id: item.targetId } })).slug).toMatch(new RegExp(`^${existing.slug}-\\d$`));
  });

  test("an export of the same site can be left out, and the check says what is here", async () => {
    const existing = await createPost(admin);
    const files = {
      "a.md": `---\ntitle: Twice\nslug: ${existing.slug}\n---\nText`,
      [`pages/${existing.slug}.md`]: `---\ntitle: A page\nslug: ${existing.slug}\n---\nText`,
    };
    const id = await upload(zip(files));
    expect((await send(id, "read")).body.import).toMatchObject({ taken: 1, isOwnExport: false, counts: { PENDING: 2 } });
    expect((await rows(id, "hasNotes=1")).items).toMatchObject([{ kind: "POST", notes: ["Its address is taken here already."], isExisting: false }]);
    await send(id, "start", { skipTaken: true });
    expect((await send(id, "run")).body.import).toMatchObject({ status: "DONE", counts: { DONE: 1, SKIPPED: 1 } });
    expect((await rows(id, "status=SKIPPED")).items).toMatchObject([{ targetId: existing.id }]);
    expect(await prisma.post.count({ where: { slug: { startsWith: existing.slug } } })).toBe(1);
    expect(await prisma.page.count({ where: { slug: existing.slug } })).toBe(1);
  });

  test("one entry that fails does not stop the others, and can be repeated", async () => {
    const slug = unique("fails");
    const id = await upload(zip({ [`${slug}-1.md`]: `# ${slug} one`, [`${slug}-2.md`]: `# ${slug} two` }));
    await send(id, "read");
    const { data, id: itemId } = await prisma.importItem.findFirstOrThrow({ where: { jobId: id, position: 0 } });
    await prisma.importItem.update({ where: { id: itemId }, data: { data: JSON.stringify({ ...JSON.parse(data!), publishedAt: "not a date" }) } });
    await send(id, "start", {});
    expect((await send(id, "run")).body.import).toMatchObject({ status: "DONE", counts: { DONE: 1, FAILED: 1 } });
    expect((await rows(id, "status=FAILED")).items[0].notes).toEqual(["It could not be saved. The log of the server says why."]);
    await prisma.importItem.update({ where: { id: itemId }, data: { data } });
    expect((await send(id, "retry")).body.import.status).toBe("RUNNING");
    expect((await send(id, "run")).body.import).toMatchObject({ status: "DONE", counts: { DONE: 2, FAILED: 0 } });
    expect((await send(id, "retry")).status).toBe(409);
  });

  test("goes on without the page, stops when it is canceled, and forgets old uploads", async () => {
    const slug = unique("cron");
    const id = await upload(zip({ [`${slug}.md`]: `# ${slug}` }));
    await send(id, "read");
    await send(id, "start", {});
    await vi.waitFor(async () => {
      await continueImports(5_000);
      expect((await rows(id)).import.status).toBe("DONE");
    });
    expect((await send(id, "cancel")).status).toBe(409);

    const canceled = await upload(zip({ "a.md": `# ${unique("canceled")}` }));
    await send(canceled, "read");
    expect((await send(canceled, "cancel")).body.import.status).toBe("CANCELED");
    expect((await send(canceled, "start", {})).status).toBe(409);
    await prisma.importJob.update({ where: { id: canceled }, data: { updatedAt: new Date("2020-01-01") } });
    await continueImports(0);
    expect((await call(getImport, { params: { id: canceled } })).status).toBe(404);
  });

  test("refuses files it cannot read and uploads that are not complete", async () => {
    const wrong = await upload(strToU8("no xml"), "WORDPRESS", "a.xml");
    const answer = await send(wrong, "read");
    expect([answer.status, answer.body.error]).toEqual([400, expect.stringContaining("not an export of WordPress")]);
    expect((await call(getImport, { params: { id: wrong } })).status).toBe(404);

    const { body } = await call(create, { body: { source: "MARKDOWN", fileName: "a.zip", sizeBytes: 100 } });
    expect((await send(body.id, "read")).body.error).toMatch(/not complete/);
    const tooFar = new Request("https://devlogia.test/api", { method: "PUT", body: "x" });
    expect((await putPart(tooFar, { params: Promise.resolve({ id: body.id, index: "7" }) } as never)).status).toBe(400);
    expect((await call(create, { body: { source: "MARKDOWN", fileName: "a.zip", sizeBytes: 1e12 } })).status).toBe(413);
  });

  test("is for administrators only", async () => {
    const id = await upload(zip({ "a.md": "# A" }));
    signIn(await createUser("editor"));
    for (const request of [call(listImports), call(create, { body: {} }), rows(id), send(id, "read"), call(exportRoute)]) {
      expect(JSON.stringify(await request)).toContain("forbidden");
    }
  });
});

test("the export as Markdown files can be imported again", async () => {
  const slug = unique("export");
  const { id: mediaId } = await (async () => {
    const { id } = await importFiles({ [`${slug}.md`]: `---\ntitle: "Export: this"\nslug: ${slug}\ndate: 2021-01-01\ntags: [${slug}]\n---\n![p](p.png)`, "p.png": picture });
    const post = await prisma.post.findUniqueOrThrow({ where: { slug } });
    const media = await prisma.media.findFirstOrThrow({ where: { ownerId: admin.id } });
    await prisma.post.update({
      where: { id: post.id },
      data: {
        canonicalUrl: "https://original.example/cross",
        ogImageUrl: media.publicUrl,
        seriesPosition: 1,
        series: { create: { slug, title: `Series ${slug}`, description: "All of it" } },
      },
    });
    await prisma.postTranslation.create({ data: { postId: post.id, locale: "id", title: "Ekspor", contentMdx: "Isi", status: "PUBLISHED" } });
    expect(id).toBeTruthy();
    return media;
  })();
  expect(mediaId).toBeTruthy();
  // Many accounts have no name.
  await prisma.user.update({ where: { id: admin.id }, data: { name: null } });

  const response = await exportRoute(new Request("https://devlogia.test/api/admin/export?format=zip&media=1"), { params: Promise.resolve({}) } as never);
  expect(response.headers.get("content-type")).toBe("application/zip");
  const bytes = new Uint8Array(await response.arrayBuffer());
  const files = unzipSync(bytes);
  expect(strFromU8(files[`posts/${slug}.md`])).toMatch(/!\[p\]\(\.\.\/media\/.+\.png\)/);
  expect(strFromU8(files[`posts/${slug}.md`])).not.toContain(admin.email);

  const { entries, files: pictures } = await readMarkdown(bytes, "export.zip");
  const entry = entries.find((item) => item.slug === slug)!;
  expect(entry).toMatchObject({
    title: "Export: this",
    isPublished: true,
    publishedAt: "2021-01-01T00:00:00.000Z",
    tags: [slug],
    authorEmail: admin.email,
    translations: [{ locale: "id", title: "Ekspor", contentMdx: "Isi", isPublished: true }],
  });
  const path = /import:([^)]+)/.exec(entry.contentMdx)![1];
  expect(pictures.find((file) => file.path === path)?.bytes.byteLength).toBeGreaterThan(50);

  // Into a site that has none of it, by somebody else.
  await prisma.series.delete({ where: { slug } });
  await postAdapter.remove(prisma, (await prisma.post.findUniqueOrThrow({ where: { slug } })).id);
  signIn(await createUser("admin"));
  const name = `posts/${slug}.md`;
  const { progress } = await importFiles({ [name]: files[name], ...Object.fromEntries(Object.entries(files).filter(([key]) => /^(data|media)\//.test(key))) });
  expect(progress.counts).toMatchObject({ DONE: 1, FAILED: 0 });
  expect(await prisma.post.findUniqueOrThrow({ where: { slug }, include: { series: true } })).toMatchObject({
    authorId: admin.id,
    canonicalUrl: "https://original.example/cross",
    ogImageUrl: expect.stringMatching(/\.png$/),
    series: { title: `Series ${slug}`, description: "All of it" },
  });
});
