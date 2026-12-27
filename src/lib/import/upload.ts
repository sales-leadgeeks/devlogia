import type { ImportSource } from "@prisma/client";

import { badRequest, conflict, notFound, payloadTooLarge } from "@/lib/api/errors";
import { readGhost } from "@/lib/import/ghost";
import { fileKey } from "@/lib/import/links";
import { readMarkdown } from "@/lib/import/markdown";
import { ImportFileError, TAKEN_NOTE, type ImportContent, type ImportEntry } from "@/lib/import/types";
import { readWordPress } from "@/lib/import/wordpress";
import { prisma } from "@/lib/prisma";

/** Fits through every host: serverless platforms often take little more than 4 MB per request. */
export const PART_BYTES = 4 * 1024 * 1024;
export const MAX_FILE_BYTES = 100 * 1024 * 1024;
const MAX_ENTRIES = 20_000;

const partKey = (index: number) => fileKey(`part:${index}`);

type NewImport = {
  readonly source: ImportSource;
  readonly fileName: string;
  readonly sizeBytes: number;
  readonly siteUrl: string | null;
};

export async function createImport(userId: string, { sizeBytes, ...input }: NewImport) {
  if (sizeBytes > MAX_FILE_BYTES) {
    throw payloadTooLarge(`The file is larger than ${MAX_FILE_BYTES / (1024 * 1024)} MB. Split it into several files.`);
  }
  const { id } = await prisma.importJob.create({
    data: { ...input, userId, options: { parts: Math.ceil(sizeBytes / PART_BYTES), sizeBytes } },
    select: { id: true },
  });
  return { id, partBytes: PART_BYTES };
}

async function requireUploading(jobId: string) {
  const job = await prisma.importJob.findUnique({ where: { id: jobId } });
  if (!job) {
    throw notFound("There is no such import");
  }
  if (job.status !== "UPLOADING") {
    throw conflict("This file was read already");
  }
  const { parts, sizeBytes } = job.options as { parts: number; sizeBytes: number };
  return { job, parts, sizeBytes };
}

export async function addPart(jobId: string, index: number, bytes: Uint8Array<ArrayBuffer>) {
  const { parts } = await requireUploading(jobId);
  if (index >= parts || bytes.byteLength === 0 || bytes.byteLength > PART_BYTES) {
    throw badRequest("This part does not belong to the file");
  }
  const key = partKey(index);
  // Sent twice when the connection breaks. The second one wins.
  await prisma.importFile.upsert({ where: { jobId_key: { jobId, key } }, create: { jobId, key, bytes }, update: { bytes } });
}

function readFile(source: ImportSource, bytes: Buffer, fileName: string, siteUrl: string | null): Promise<ImportContent> {
  switch (source) {
    case "WORDPRESS":
      return readWordPress(bytes.toString("utf8"));
    case "GHOST":
      return readGhost(bytes.toString("utf8"), siteUrl);
    case "MARKDOWN":
      return readMarkdown(bytes, fileName);
  }
}

/** Which entries have the address of something that is here, unless it came from the same entry. */
async function findTaken(entries: readonly ImportEntry[]) {
  const query = (kind: ImportEntry["kind"]) => ({
    where: { slug: { in: entries.filter((entry) => entry.kind === kind).map(({ slug }) => slug) } },
    select: { slug: true, importKey: true },
  });
  const [posts, pages] = await Promise.all([prisma.post.findMany(query("POST")), prisma.page.findMany(query("PAGE"))]);
  return ({ kind, slug, key }: ImportEntry) => (kind === "POST" ? posts : pages).some((row) => row.slug === slug && row.importKey !== key);
}

const withNotes = (entry: ImportEntry) => ({ data: JSON.stringify(entry), notes: entry.notes.join("\n") || null });

/** Puts the parts together, reads the file and lists what is in it. Creates no posts yet. */
export async function readImport(jobId: string) {
  const { job, parts, sizeBytes } = await requireUploading(jobId);
  const chunks: Uint8Array[] = [];
  for (let index = 0; index < parts; index += 1) {
    const part = await prisma.importFile.findUnique({ where: { jobId_key: { jobId, key: partKey(index) } }, select: { bytes: true } });
    if (!part?.bytes) {
      throw badRequest("The upload is not complete. Try again.");
    }
    chunks.push(part.bytes);
  }
  const bytes = Buffer.concat(chunks);
  if (bytes.byteLength !== sizeBytes) {
    throw badRequest("The upload is not complete. Try again.");
  }

  let content: ImportContent;
  try {
    content = await readFile(job.source, bytes, job.fileName, job.siteUrl);
    if (content.entries.length === 0) {
      throw new ImportFileError("There are no posts or pages in this file.");
    }
    if (content.entries.length > MAX_ENTRIES) {
      throw new ImportFileError(`The file has more than ${MAX_ENTRIES} entries. Split it into several files.`);
    }
  } catch (error) {
    if (error instanceof ImportFileError) {
      await prisma.importJob.delete({ where: { id: jobId } });
      throw badRequest(error.message);
    }
    throw error;
  }

  const seen = new Set<string>();
  const entries = content.entries.filter(({ key }) => !seen.has(key) && seen.add(key));
  // One request at a time may do this; a second one finds another status.
  const { count } = await prisma.importJob.updateMany({
    where: { id: jobId, status: "UPLOADING" },
    data: { status: "READY", siteUrl: content.siteUrl?.slice(0, 512), notes: content.notes.join("\n") || null, options: { isOwnExport: content.isOwnExport === true } },
  });
  if (count === 0) {
    throw conflict("This file was read already");
  }
  await prisma.importFile.deleteMany({ where: { jobId } });
  for (const file of content.files) {
    await prisma.importFile.create({ data: { jobId, key: fileKey(`import:${file.path}`), bytes: Buffer.from(file.bytes) } });
  }
  for (let start = 0; start < entries.length; start += 50) {
    const batch = entries.slice(start, start + 50);
    const isTaken = await findTaken(batch);
    await prisma.importItem.createMany({
      data: batch.map((entry, offset) => ({
        jobId,
        position: start + offset,
        kind: entry.kind,
        importKey: entry.key,
        title: entry.title,
        ...withNotes(isTaken(entry) ? { ...entry, notes: [TAKEN_NOTE, ...entry.notes] } : entry),
      })),
    });
  }
}
