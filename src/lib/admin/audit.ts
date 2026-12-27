import type { Prisma } from "@prisma/client";

import { accountLabel, accountLabelSelect } from "@/lib/account/personal-data";
import { findPage } from "@/lib/pagination";
import { prisma } from "@/lib/prisma";

/** The first part of an action, such as "post" of "post:publish", with the names people see. */
export const AUDIT_AREAS = {
  post: "Posts",
  page: "Pages",
  series: "Series",
  media: "Media",
  comment: "Comments",
  user: "Users",
  auth: "Sign-in and security",
  api_key: "API keys",
  webhook: "Webhooks",
  newsletter: "Newsletter",
  job: "Jobs",
  settings: "Settings",
  ai: "AI",
  content: "Import and export",
  workspace: "Workspaces",
  plugin: "Plugins",
} as const;

export type AuditArea = keyof typeof AUDIT_AREAS;

type ListOptions = {
  readonly area?: AuditArea | null;
  /** Part of the actor's email address, or the exact ID of what was changed. */
  readonly search?: string;
  readonly cursor?: string | null;
  readonly limit: number;
};

export async function listAuditLog({ area, search, cursor, limit }: ListOptions) {
  const filter: Prisma.AuditLogWhereInput = {
    // Page views are stored in the same table. They would bury everything else.
    ...(area ? { action: { startsWith: `${area}:` } } : { NOT: { action: { startsWith: "telemetry:" } } }),
    ...(search ? { OR: [{ targetId: search }, { user: { is: { email: { contains: search } } } }] } : {}),
  };
  const { items, nextCursor } = await findPage({
    cursor,
    limit,
    sortBy: "createdAt",
    find: ({ where, ...page }) =>
      prisma.auditLog.findMany({ ...page, where: { AND: [where, filter] }, include: { user: { select: accountLabelSelect } } }),
  });
  return {
    entries: items.map(({ user, createdAt, ...entry }) => ({ ...entry, actor: accountLabel(user), createdAt: createdAt.toISOString() })),
    nextCursor,
  };
}

export type AuditEntry = Awaited<ReturnType<typeof listAuditLog>>["entries"][number];
