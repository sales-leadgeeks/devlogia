import type { Prisma, SubmissionStatus } from "@prisma/client";
import type { z } from "zod";

import { conflict, forbidden, notFound } from "@/lib/api/errors";
import { findPage } from "@/lib/pagination";
import { prisma } from "@/lib/prisma";
import { slugify } from "@/lib/utils";
import { manifestSchema, type submissionReviewSchema, type submissionSchema, type submissionUpdateSchema } from "@/lib/validations/submission";

type Row = Prisma.PluginSubmissionGetPayload<object>;
type Input = z.output<typeof submissionSchema>;

const STATUS = { IN_REVIEW: "in_review", DRAFT: "draft", APPROVED: "approved", REJECTED: "rejected" } as const satisfies Record<SubmissionStatus, string>;
const texts = (value: Prisma.JsonValue) => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : []);

const toSubmission = ({ scopes, badges, status, createdAt, updatedAt, decidedAt, ...row }: Row) => ({
  ...row,
  scopes: texts(scopes),
  badges: texts(badges),
  status: STATUS[status],
  createdAt: createdAt.toISOString(),
  updatedAt: updatedAt.toISOString(),
  decidedAt: decidedAt?.toISOString() ?? null,
});
export type Submission = ReturnType<typeof toSubmission>;

type ListOptions = { readonly ownerId?: string; readonly status?: SubmissionStatus; readonly cursor?: string; readonly limit: number };

export async function listSubmissions({ ownerId, status, cursor, limit }: ListOptions) {
  const { items, nextCursor } = await findPage({
    cursor,
    limit,
    sortBy: "createdAt",
    find: ({ where, ...page }) => prisma.pluginSubmission.findMany({ ...page, where: { AND: [where, { ownerId, status }] } }),
  });
  return { submissions: items.map(toSubmission), nextCursor };
}

const unique = (values: readonly string[]) => [...new Set(values)];

export async function createSubmission(ownerId: string, { scopes, ...input }: Input) {
  return toSubmission(await prisma.pluginSubmission.create({ data: { ownerId, ...input, scopes: unique(scopes), badges: [] } }));
}

/** Changes a submission of one's own. What was reviewed must be what is approved, so the review starts again. */
export async function updateSubmission(ownerId: string, id: string, { scopes, ...changes }: z.output<typeof submissionUpdateSchema>) {
  const current = await prisma.pluginSubmission.findUnique({ where: { id }, select: { ownerId: true } });
  if (!current) {
    throw notFound("Submission not found");
  }
  if (current.ownerId !== ownerId) {
    throw forbidden("You cannot modify this submission");
  }
  const data = { ...changes, ...(scopes ? { scopes: unique(scopes) } : {}), status: "IN_REVIEW", decidedAt: null, reviewerId: null } as const;
  return toSubmission(await prisma.pluginSubmission.update({ where: { id }, data }));
}

/** An approved plugin is in the catalogue. A newer version of it replaces the entry. */
async function publish(tx: Prisma.TransactionClient, { ownerId, manifest, repoUrl, version }: Row) {
  const { name } = manifestSchema.parse(JSON.parse(manifest));
  const slug = slugify(name).slice(0, 191);
  const existing = await tx.plugin.findUnique({ where: { slug }, select: { id: true, createdById: true } });
  if (!slug || (existing && existing.createdById !== ownerId)) {
    throw conflict("Another plugin in the catalogue has this name. Ask the author to choose another one.");
  }
  const data = { name, version, repositoryUrl: repoUrl, visibility: "PUBLIC" } as const;
  const plugin = existing
    ? await tx.plugin.update({ where: { id: existing.id }, data, select: { id: true } })
    : await tx.plugin.create({ data: { ...data, slug, createdById: ownerId }, select: { id: true } });
  return plugin.id;
}

export async function reviewSubmission(reviewerId: string, id: string, review: z.output<typeof submissionReviewSchema>) {
  const status = ({ draft: "DRAFT", approved: "APPROVED", rejected: "REJECTED" } as const)[review.status];
  return prisma.$transaction(async (tx) => {
    const current = await tx.pluginSubmission.findUnique({ where: { id } });
    if (!current) {
      throw notFound("Submission not found");
    }
    const { count } = await tx.pluginSubmission.updateMany({
      where: { id, updatedAt: new Date(review.expectedUpdatedAt) },
      data: {
        status,
        reviewerId,
        notes: review.notes?.trim() || null,
        badges: unique(review.badges),
        decidedAt: new Date(),
        ...(status === "APPROVED" ? { pluginId: await publish(tx, current) } : {}),
      },
    });
    if (count === 0) {
      throw conflict("The author changed this submission in the meantime. Look at it again.");
    }
    await tx.auditLog.create({ data: { userId: reviewerId, action: "submission:review", targetId: id, meta: { status: review.status } } });
    return toSubmission(await tx.pluginSubmission.findUniqueOrThrow({ where: { id } }));
  });
}
