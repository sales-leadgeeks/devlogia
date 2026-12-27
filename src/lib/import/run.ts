import { Prisma, type ImportItem, type ImportJob } from "@prisma/client";
import { z } from "zod";

import { conflict, HttpError, notFound } from "@/lib/api/errors";
import type { ContentEffects } from "@/lib/cms/engine";
import { pageAdapter } from "@/lib/cms/pages";
import { postAdapter } from "@/lib/cms/posts";
import { originalHash } from "@/lib/cms/translations";
import { fileKey, imageUrls, postPathOf, replaceImages } from "@/lib/import/links";
import { FILE_PREFIX, TAKEN_NOTE, type ImportedComment, type ImportEntry } from "@/lib/import/types";
import { logger } from "@/lib/logger";
import { countWords } from "@/lib/markdown/words";
import { storeMedia } from "@/lib/media/store";
import { prisma } from "@/lib/prisma";
import { downloadGuarded } from "@/lib/security/outbound-url";
import { getStorageConfig } from "@/lib/storage";

export const importOptionsSchema = z.object({
  /** Published posts of the old site go live here as well. Otherwise everything becomes a draft. */
  keepPublished: z.boolean().default(true),
  /** Copies pictures from the old site. Pictures from an archive are always taken over. */
  copyImages: z.boolean().default(true),
  importComments: z.boolean().default(true),
  /** For an export of this very site: leaves out what has the address of something else. */
  skipTaken: z.boolean().default(false),
});
export type ImportOptions = z.infer<typeof importOptionsSchema>;

const LOCK_MS = 3 * 60_000;
const NOT_SAVED = "It could not be saved. The log of the server says why.";

type Tx = Prisma.TransactionClient;
type Outcome = "done" | "out of time";

export async function startImport(jobId: string, options: ImportOptions) {
  const { count } = await prisma.importJob.updateMany({ where: { id: jobId, status: "READY" }, data: { status: "RUNNING", options } });
  if (count === 0) {
    throw conflict("This import was started already");
  }
}

/** Tries again what did not work. */
export async function retryImport(jobId: string) {
  const { count } = await prisma.importItem.updateMany({ where: { jobId, status: "FAILED", data: { not: null } }, data: { status: "PENDING" } });
  if (count === 0) {
    throw conflict("There is nothing to repeat");
  }
  // Pictures that could not be loaded get another chance, too.
  await prisma.importFile.deleteMany({ where: { jobId, publicUrl: "" } });
  await prisma.importJob.updateMany({ where: { id: jobId, status: "DONE" }, data: { status: "RUNNING", finishedAt: null } });
}

/** WordPress shows smaller copies such as "photo-300x200.jpg". The original is next to them. */
const candidates = (url: string) => {
  const original = url.replace(/-\d{2,4}x\d{2,4}(?=\.[a-z]{3,4}(?:\?|$))/i, "");
  return original === url ? [url] : [original, url];
};

async function loadPicture(url: string, stored: Uint8Array | null | undefined) {
  if (stored) {
    return Buffer.from(stored);
  }
  for (const address of candidates(url)) {
    try {
      const { body } = await downloadGuarded(address, {
        maxBytes: getStorageConfig().maxFileSizeBytes,
        headers: { Accept: "image/avif,image/webp,image/*;q=0.8" },
      });
      return body;
    } catch (error) {
      logger.info({ err: error }, "A picture of an import could not be loaded");
    }
  }
  return null;
}

/** The new address of a picture, or null when there is none. Every address is loaded once per import. */
async function takePicture(job: ImportJob, url: string): Promise<string | null> {
  const where = { jobId_key: { jobId: job.id, key: fileKey(url) } };
  const row = await prisma.importFile.findUnique({ where });
  if (row?.publicUrl !== null && row?.publicUrl !== undefined) {
    return row.publicUrl || null;
  }

  let publicUrl = "";
  const bytes = await loadPicture(url, row?.bytes);
  if (bytes) {
    try {
      const name = url.replace(FILE_PREFIX, "").split(/[?#]/)[0].split("/").pop() ?? "";
      const { media } = await storeMedia(bytes, { ownerId: job.userId, name, imagesOnly: true, sourceUrl: url.startsWith(FILE_PREFIX) ? undefined : url });
      publicUrl = media.publicUrl;
    } catch (error) {
      // Storage that does not answer is a reason to stop. A file that is no picture is not.
      if (!(error instanceof HttpError) || error.status >= 500) {
        throw error;
      }
    }
  }
  const data = { publicUrl, bytes: null };
  await prisma.importFile.upsert({ where, create: { jobId: job.id, key: where.jobId_key.key, ...data }, update: data });
  return publicUrl || null;
}

async function createComments(tx: Tx, postId: string, comments: readonly ImportedComment[]) {
  const sorted = [...comments].sort((a, b) => a.date.localeCompare(b.date));
  /** Our threads have two levels, so a reply to a reply belongs to the first comment. */
  const known = new Map<string, { readonly id: string; readonly threadId: string }>();
  for (const comment of sorted) {
    const parent = comment.parentId ? known.get(comment.parentId) : undefined;
    const createdAt = new Date(comment.date);
    const { id } = await tx.comment.create({
      data: {
        postId,
        parentId: parent?.threadId ?? null,
        replyToId: parent?.id ?? null,
        authorName: comment.name.slice(0, 80),
        authorEmail: comment.email.slice(0, 191),
        content: comment.text.slice(0, 10_000),
        status: "APPROVED",
        createdAt,
      },
      select: { id: true },
    });
    known.set(comment.id, { id, threadId: parent?.threadId ?? id });
  }
}

const findExisting = (tx: Tx | typeof prisma, { kind, importKey }: Pick<ImportItem, "kind" | "importKey">) =>
  kind === "POST"
    ? tx.post.findUnique({ where: { importKey }, select: { id: true } })
    : tx.page.findUnique({ where: { importKey }, select: { id: true } });

const findAtAddress = ({ kind, slug }: ImportEntry) =>
  kind === "POST" ? prisma.post.findUnique({ where: { slug }, select: { id: true } }) : prisma.page.findUnique({ where: { slug }, select: { id: true } });

type Saved = { readonly id: string; readonly slug: string };

/** Creates the post or page. No webhooks and no newsletter: readers know these posts already. */
async function createEntry(tx: Tx, job: ImportJob, entry: ImportEntry, options: ImportOptions, authorId: string): Promise<Saved> {
  const { title, slug, contentMdx, key: importKey } = entry;
  const isLive = entry.isPublished && options.keepPublished;
  const publishedAt = entry.publishedAt ? new Date(entry.publishedAt) : isLive ? new Date() : null;
  const columns = {
    importKey,
    status: isLive ? ("PUBLISHED" as const) : ("DRAFT" as const),
    publishedAt,
    ...(publishedAt ? { createdAt: publishedAt } : {}),
  };
  const meta = { source: job.source, importId: job.id, status: columns.status };

  if (entry.kind === "PAGE") {
    const { id } = await pageAdapter.create(tx, { title, slug, contentMdx }, authorId);
    const row = await tx.page.update({ where: { id }, data: columns });
    await pageAdapter.snapshot(tx, row, job.userId, "manual");
    await tx.auditLog.create({ data: { userId: job.userId, action: "page:import", targetId: id, meta: { ...meta, slug: row.slug } } });
    return row;
  }

  const { summary, coverUrl, seoTitle, seoDescription, canonicalUrl, ogImageUrl, tags, locale, series, translations = [] } = entry;
  const content = { title, slug, contentMdx, summary, coverUrl, seoTitle, seoDescription, canonicalUrl, ogImageUrl, tags, locale, ...(series ? { series } : {}) };
  const { id } = await postAdapter.create(tx, content, authorId);
  await tx.post.update({ where: { id }, data: columns });
  if (series?.description) {
    await tx.series.updateMany({ where: { posts: { some: { id } }, description: null }, data: { description: series.description.slice(0, 500) } });
  }
  const row = await tx.post.findUniqueOrThrow({ where: { id }, include: { tags: { include: { tag: true } }, series: { select: { slug: true, title: true } } } });
  await postAdapter.snapshot(tx, row, job.userId, "manual");
  await tx.postTranslation.createMany({
    data: translations.map(({ isPublished, ...text }) => ({
      ...text,
      postId: id,
      wordCount: countWords(text.contentMdx),
      sourceHash: originalHash(row),
      editorId: job.userId,
      ...(isPublished && options.keepPublished ? { status: "PUBLISHED" as const, publishedAt: new Date() } : {}),
    })),
  });
  if (isLive) {
    // Subscribers do not hear about imported posts, neither one by one nor in the weekly summary.
    await tx.announcement.create({ data: { postId: id, canceledAt: new Date() } });
  }
  if (options.importComments) {
    await createComments(tx, id, entry.comments);
  }
  await tx.auditLog.create({ data: { userId: job.userId, action: "post:import", targetId: id, meta: { ...meta, slug: row.slug } } });
  return row;
}

/** Finds the account of an author by email address. Everybody else's posts go to the person who imports. */
async function findAuthor(job: ImportJob, email: string | null) {
  const user = email ? await prisma.user.findUnique({ where: { email }, select: { id: true } }) : null;
  if (!user && !job.userId) {
    throw conflict("The account that started this import does not exist any more");
  }
  return { id: user?.id ?? job.userId!, isMatch: Boolean(user) || !email };
}

async function processItem(job: ImportJob, item: ImportItem, options: ImportOptions, deadline: number, paths: Set<string>): Promise<Outcome> {
  const entry = item.data ? (JSON.parse(item.data) as ImportEntry) : null;
  const existing = (await findExisting(prisma, item)) ?? (entry && options.skipTaken ? await findAtAddress(entry) : null);
  if (existing || !entry) {
    await prisma.importItem.update({ where: { id: item.id }, data: { status: "SKIPPED", targetId: existing?.id, data: null } });
    return "done";
  }

  const texts = [entry.contentMdx, ...(entry.translations ?? []).map((translation) => translation.contentMdx)];
  const wanted = [...texts.flatMap(imageUrls), entry.coverUrl ?? "", entry.ogImageUrl ?? ""].filter(
    (url) => url.startsWith(FILE_PREFIX) || (options.copyImages && /^https?:\/\//i.test(url)),
  );
  const pictures = new Map<string, string>();
  const missing: string[] = [];
  for (const url of new Set(wanted)) {
    // What was loaded so far is remembered, so the next request continues here.
    if (Date.now() > deadline) {
      return "out of time";
    }
    const publicUrl = await takePicture(job, url);
    if (publicUrl) {
      pictures.set(url, publicUrl);
    } else {
      missing.push(url.replace(FILE_PREFIX, ""));
      pictures.set(url, url.replace(FILE_PREFIX, "/"));
    }
  }

  const author = await findAuthor(job, entry.authorEmail);
  // Longer addresses do not fit, and a broken picture is worse than none.
  const pictureFor = (url: string | null | undefined) => {
    const address = url ? (pictures.get(url) ?? url) : null;
    return address && address.length <= 512 && !missing.includes(url!.replace(FILE_PREFIX, "")) ? address : null;
  };
  const ready: ImportEntry = {
    ...entry,
    contentMdx: replaceImages(entry.contentMdx, pictures),
    translations: entry.translations?.map((translation) => ({ ...translation, contentMdx: replaceImages(translation.contentMdx, pictures) })),
    coverUrl: pictureFor(entry.coverUrl),
    ogImageUrl: pictureFor(entry.ogImageUrl),
  };

  await prisma.$transaction(
    async (tx) => {
      const { id, slug } = await createEntry(tx, job, ready, options, author.id);
      const notes = [
        ...entry.notes.filter((note) => note !== TAKEN_NOTE),
        ...(missing.length > 0 ? [`Pictures that could not be copied: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? " and more" : ""}.`] : []),
        ...(slug === entry.slug ? [] : [`The address ${postPathOf(entry)} was taken, so it is at ${postPathOf({ ...entry, slug })}.`]),
        ...(author.isMatch ? [] : [`Its author, ${entry.authorEmail}, has no account here, so it belongs to you.`]),
      ];
      await tx.importItem.update({ where: { id: item.id }, data: { status: "DONE", targetId: id, data: null, notes: notes.join("\n") || null } });
      if (ready.isPublished && options.keepPublished) {
        paths.add(postPathOf({ ...entry, slug }));
      }
    },
    { timeout: 30_000 },
  );
  return "done";
}

/**
 * Works on an import for a limited time. The console calls it again and again while the page is
 * open, and the job runner continues after that. Only one of them works at any moment, and an entry
 * is created once, however often this stops half way.
 */
export async function runImport(jobId: string, budgetMs: number): Promise<ContentEffects> {
  const lock = () => new Date(Date.now() + LOCK_MS);
  const now = new Date();
  const { count } = await prisma.importJob.updateMany({
    where: { id: jobId, status: "RUNNING", OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] },
    data: { lockedUntil: lock() },
  });
  if (count === 0) {
    return { paths: [], hasEvents: false };
  }

  const job = await prisma.importJob.findUniqueOrThrow({ where: { id: jobId } });
  const options = importOptionsSchema.parse(job.options ?? {});
  const deadline = Date.now() + budgetMs;
  const paths = new Set<string>();
  try {
    while (Date.now() < deadline) {
      const item = await prisma.importItem.findFirst({ where: { jobId, status: "PENDING" }, orderBy: { position: "asc" } });
      if (!item) {
        await prisma.$transaction([
          prisma.importJob.updateMany({ where: { id: jobId, status: "RUNNING" }, data: { status: "DONE", finishedAt: new Date() } }),
          prisma.importFile.deleteMany({ where: { jobId, bytes: { not: null } } }),
        ]);
        break;
      }
      try {
        if ((await processItem(job, item, options, deadline, paths)) === "out of time") {
          break;
        }
      } catch (error) {
        const isTwice = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002" && (await findExisting(prisma, item));
        if (isTwice) {
          await prisma.importItem.update({ where: { id: item.id }, data: { status: "SKIPPED", targetId: isTwice.id, data: null } });
          continue;
        }
        logger.error({ err: error, importId: jobId, position: item.position }, "An imported entry could not be saved");
        const reason = error instanceof HttpError ? error.message : NOT_SAVED;
        const notes = [...(item.notes?.split("\n") ?? []).filter((note) => note !== reason), reason].join("\n");
        await prisma.importItem.updateMany({ where: { id: item.id }, data: { status: "FAILED", notes } });
      }
      // Canceled in the meantime.
      const { count: isRunning } = await prisma.importJob.updateMany({ where: { id: jobId, status: "RUNNING" }, data: { lockedUntil: lock() } });
      if (isRunning === 0) {
        break;
      }
    }
  } finally {
    await prisma.importJob.updateMany({ where: { id: jobId }, data: { lockedUntil: null } });
  }
  return { paths: [...paths], hasEvents: false };
}

/** Stops an import. What it created stays. */
export async function cancelImport(jobId: string) {
  const { count } = await prisma.importJob.updateMany({
    where: { id: jobId, status: { in: ["UPLOADING", "READY", "RUNNING"] } },
    data: { status: "CANCELED", finishedAt: new Date() },
  });
  if (count === 0) {
    throw (await prisma.importJob.count({ where: { id: jobId } })) > 0 ? conflict("This import is finished") : notFound("There is no such import");
  }
  await prisma.importFile.deleteMany({ where: { jobId } });
}

const DAY_MS = 86_400_000;

/** For the job runner: goes on with imports whose page was closed, and removes uploads nobody used. */
export async function continueImports(budgetMs: number, now = new Date()) {
  const running = await prisma.importJob.findFirst({ where: { status: "RUNNING" }, orderBy: { updatedAt: "asc" }, select: { id: true } });
  const effects = running ? await runImport(running.id, budgetMs) : { paths: [], hasEvents: false };
  const { count: removed } = await prisma.importJob.deleteMany({
    where: { status: { in: ["UPLOADING", "READY", "CANCELED"] }, updatedAt: { lt: new Date(now.getTime() - 7 * DAY_MS) } },
  });
  return { effects, continued: running ? 1 : 0, removed };
}
