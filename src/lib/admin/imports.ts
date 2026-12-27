import type { ImportItemStatus } from "@prisma/client";

import { notFound } from "@/lib/api/errors";
import { TAKEN_NOTE } from "@/lib/import/types";
import { prisma } from "@/lib/prisma";

const summarySelect = { id: true, source: true, fileName: true, siteUrl: true, status: true, notes: true, createdAt: true, finishedAt: true } as const;

type Counts = Record<ImportItemStatus, number>;
const NONE: Counts = { PENDING: 0, DONE: 0, SKIPPED: 0, FAILED: 0 };

async function countItems(jobIds: readonly string[]) {
  const groups = await prisma.importItem.groupBy({ by: ["jobId", "status"], where: { jobId: { in: [...jobIds] } }, _count: { _all: true } });
  const counts = new Map(jobIds.map((id) => [id, { ...NONE }]));
  groups.forEach(({ jobId, status, _count }) => (counts.get(jobId)![status] = _count._all));
  return counts;
}

export async function listImports() {
  const jobs = await prisma.importJob.findMany({
    where: { status: { not: "UPLOADING" } },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: summarySelect,
  });
  const counts = await countItems(jobs.map(({ id }) => id));
  return jobs.map((job) => ({ ...job, createdAt: job.createdAt.toISOString(), finishedAt: job.finishedAt?.toISOString() ?? null, counts: counts.get(job.id)! }));
}

export type ImportSummary = Awaited<ReturnType<typeof listImports>>[number];

export type ImportProgress = ImportSummary & {
  /** How many entries have the address of something else that is here. Only known before the start. */
  readonly taken: number;
  readonly isOwnExport: boolean;
};

export async function loadProgress(jobId: string): Promise<ImportProgress> {
  const found = await prisma.importJob.findUnique({ where: { id: jobId }, select: { ...summarySelect, options: true } });
  if (!found) {
    throw notFound("There is no such import");
  }
  const { options, ...job } = found;
  // Before the start, only this is stored there.
  const isOwnExport = (options as { isOwnExport?: boolean } | null)?.isOwnExport === true;
  const counts = (await countItems([jobId])).get(jobId)!;
  const taken = job.status === "READY" ? await prisma.importItem.count({ where: { jobId, notes: { contains: TAKEN_NOTE } } }) : 0;
  return { ...job, createdAt: job.createdAt.toISOString(), finishedAt: job.finishedAt?.toISOString() ?? null, counts, taken, isOwnExport };
}

const PAGE_SIZE = 50;

type ItemFilter = { readonly after: number; readonly status?: ImportItemStatus; readonly hasNotes?: boolean };

/** What an import contains, in the order of the file, and what became of it. */
export async function listImportItems(jobId: string, { after, status, hasNotes }: ItemFilter) {
  const rows = await prisma.importItem.findMany({
    where: { jobId, position: { gt: after }, ...(status ? { status } : {}), ...(hasNotes ? { notes: { not: null } } : {}) },
    orderBy: { position: "asc" },
    take: PAGE_SIZE + 1,
    select: { position: true, kind: true, importKey: true, title: true, status: true, notes: true, targetId: true },
  });
  const items = rows.slice(0, PAGE_SIZE);
  const keys = (kind: "POST" | "PAGE") => items.filter((item) => item.kind === kind && item.status === "PENDING").map((item) => item.importKey);
  // The trial run says which entries are here already, also when somebody imported them in the meantime.
  const [posts, pages] = await Promise.all([
    prisma.post.findMany({ where: { importKey: { in: keys("POST") } }, select: { id: true, importKey: true } }),
    prisma.page.findMany({ where: { importKey: { in: keys("PAGE") } }, select: { id: true, importKey: true } }),
  ]);
  const existing = new Map([...posts, ...pages].map((row) => [row.importKey, row.id]));
  return {
    items: items.map(({ importKey, notes, targetId, ...item }) => ({
      ...item,
      notes: notes?.split("\n") ?? [],
      targetId: targetId ?? existing.get(importKey) ?? null,
      isExisting: existing.has(importKey) || item.status === "SKIPPED",
    })),
    next: rows.length > PAGE_SIZE ? items[items.length - 1].position : null,
  };
}

export type ImportItemRow = Awaited<ReturnType<typeof listImportItems>>["items"][number];
