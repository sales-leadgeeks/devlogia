import path from "node:path";

import { strToU8, Zip, ZipDeflate, ZipPassThrough } from "fflate";
import { stringify as toYaml } from "yaml";

import { imageUrls, replaceImages } from "@/lib/import/links";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { siteConfig } from "@/lib/seo";
import { readObject } from "@/lib/storage";

type ExportFile = { readonly name: string; readonly data: string | Uint8Array };

const BATCH = 100;

/** Reads a table in batches by ID, so that its size does not matter. */
async function* batches<Row extends { readonly id: string }>(load: (after: string | undefined) => Promise<Row[]>) {
  let after: string | undefined;
  for (;;) {
    const rows = await load(after);
    yield* rows;
    if (rows.length < BATCH) {
      return;
    }
    after = rows[rows.length - 1].id;
  }
}

const nextPage = (after: string | undefined) => ({
  orderBy: { id: "asc" as const },
  take: BATCH,
  ...(after ? { cursor: { id: after }, skip: 1 } : {}),
});

/** Leaves out what has no value. */
const frontMatter = (fields: Record<string, unknown>, body: string) => {
  const entries = Object.entries(fields).filter(([, value]) => value !== null && value !== undefined && !(Array.isArray(value) && value.length === 0));
  return `---\n${toYaml(Object.fromEntries(entries))}---\n\n${body}\n`;
};

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

const README = `This is an export of ${siteConfig.name} (${siteConfig.url}).

posts/    One Markdown file per post. The lines at the top hold the title, date, tags and so on.
          "name.id.md" is the translation of "name.md" into the language "id".
pages/    Pages such as "About".
media/    The files of the media library, if they are part of this export.
data/     Authors, series and comments as JSON.

You can import this file into another Devlogia site: console, Import and export, Markdown files.
Comments are not imported. Many other systems read the Markdown files as well.
`;

/** Links to files of the media library become links into the archive. */
function linkMedia(folder: string, urls: ReadonlyMap<string, string>) {
  const target = (url: string) => {
    const file = urls.get(url);
    return file ? path.posix.relative(folder, file) : undefined;
  };
  return {
    text: (markdown: string) => replaceImages(markdown, new Map(imageUrls(markdown).flatMap((url) => (target(url) ? [[url, target(url)!] as const] : [])))),
    url: (url: string | null) => (url && target(url)) || url,
  };
}

/** Every file of the export, one after the other. */
async function* exportFiles(withMedia: boolean): AsyncGenerator<ExportFile> {
  yield { name: "README.txt", data: README };

  const media = new Map<string, string>();
  if (withMedia) {
    for await (const file of batches((after) => prisma.media.findMany({ ...nextPage(after), select: { id: true, path: true, publicUrl: true } }))) {
      media.set(file.publicUrl, path.posix.join("media", file.path.replace(/^\/?uploads\//, "")));
    }
  }
  const [inPosts, inPages] = [linkMedia("posts", media), linkMedia("pages", media)];

  const posts = batches((after) =>
    prisma.post.findMany({
      ...nextPage(after),
      include: {
        author: { select: { name: true } },
        series: { select: { title: true } },
        tags: { select: { tag: { select: { name: true } } } },
        translations: true,
      },
    }),
  );
  for await (const post of posts) {
    const fields = {
      title: post.title,
      slug: post.slug,
      status: post.status.toLowerCase(),
      date: post.publishedAt?.toISOString(),
      updated: post.updatedAt.toISOString(),
      locale: post.locale,
      description: post.summary,
      tags: post.tags.map(({ tag }) => tag.name),
      series: post.series?.title,
      seriesPosition: post.seriesPosition,
      cover: inPosts.url(post.coverUrl),
      author: post.author.name,
      // In data/authors.json, so that no email address is in the articles.
      authorId: post.authorId,
      seoTitle: post.seoTitle,
      seoDescription: post.seoDescription,
      canonical: post.canonicalUrl,
      socialImage: inPosts.url(post.ogImageUrl),
    };
    yield { name: `posts/${post.slug}.md`, data: frontMatter(fields, inPosts.text(post.contentMdx)) };
    for (const translation of post.translations) {
      const { title, locale, summary, seoTitle, seoDescription, status } = translation;
      yield {
        name: `posts/${post.slug}.${locale}.md`,
        data: frontMatter(
          { title, translationOf: post.slug, status: status.toLowerCase(), locale, description: summary, seoTitle, seoDescription },
          inPosts.text(translation.contentMdx),
        ),
      };
    }
  }

  for await (const page of batches((after) => prisma.page.findMany(nextPage(after)))) {
    const fields = { title: page.title, slug: page.slug, type: "page", status: page.status.toLowerCase(), date: page.publishedAt?.toISOString() };
    yield { name: `pages/${page.slug}.md`, data: frontMatter(fields, inPages.text(page.contentMdx)) };
  }

  const authors = await prisma.user.findMany({
    where: { OR: [{ posts: { some: {} } }, { pages: { some: {} } }] },
    select: { id: true, name: true, email: true, slug: true, bio: true, websiteUrl: true, avatarUrl: true },
  });
  yield { name: "data/authors.json", data: json(authors) };
  yield { name: "data/series.json", data: json(await prisma.series.findMany({ select: { slug: true, title: true, description: true } })) };

  const comments: unknown[] = [];
  const allComments = batches((after) =>
    prisma.comment.findMany({
      ...nextPage(after),
      select: { id: true, parentId: true, authorName: true, authorEmail: true, content: true, status: true, createdAt: true, post: { select: { slug: true } } },
    }),
  );
  for await (const { post, ...comment } of allComments) {
    comments.push({ post: post.slug, ...comment });
  }
  yield { name: "data/comments.json", data: json(comments) };

  if (withMedia) {
    for await (const file of batches((after) => prisma.media.findMany({ ...nextPage(after), select: { id: true, path: true, publicUrl: true } }))) {
      const data = await readObject(file.path).catch((error: unknown) => {
        logger.warn({ err: error, objectPath: file.path }, "A file could not be exported");
        return null;
      });
      if (data) {
        yield { name: media.get(file.publicUrl)!, data };
      }
    }
  }
}

/** A ZIP archive that is written while it is sent. Only one file at a time is in memory. */
export function exportArchive(withMedia: boolean): ReadableStream<Uint8Array> {
  const files = exportFiles(withMedia);
  let chunks: Uint8Array[] = [];
  let isFinished = false;
  let failure: Error | null = null;
  const zip = new Zip((error, chunk, isLast) => {
    failure ??= error;
    if (chunk) {
      chunks.push(chunk);
    }
    isFinished ||= isLast;
  });

  return new ReadableStream({
    async pull(controller) {
      while (chunks.length === 0 && !isFinished) {
        const { done, value } = await files.next();
        if (done) {
          zip.end();
        } else {
          // Pictures are compressed already.
          const entry = typeof value.data === "string" ? new ZipDeflate(value.name, { level: 6 }) : new ZipPassThrough(value.name);
          zip.add(entry);
          entry.push(typeof value.data === "string" ? strToU8(value.data) : value.data, true);
        }
        if (failure) {
          throw failure;
        }
      }
      chunks.forEach((chunk) => controller.enqueue(chunk));
      chunks = [];
      if (isFinished) {
        controller.close();
      }
    },
    cancel: () => void files.return(undefined),
  });
}
