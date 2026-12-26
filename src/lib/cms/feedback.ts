import type { ContentKind } from "@/lib/cms/lifecycle";
import { prisma } from "@/lib/prisma";

/** The note the last reviewer left when they asked for changes. */
export async function latestFeedback(kind: ContentKind, id: string) {
  const entry = await prisma.auditLog.findFirst({
    where: { targetId: id, action: `${kind}:request_changes` },
    orderBy: { createdAt: "desc" },
    select: { meta: true, createdAt: true },
  });
  const feedback = (entry?.meta as { feedback?: unknown } | null)?.feedback;
  return entry && typeof feedback === "string" ? { text: feedback, createdAt: entry.createdAt.toISOString() } : null;
}

/** The same for many items at once, by their ID. */
export async function latestFeedbackFor(ids: readonly string[]) {
  const entries =
    ids.length === 0
      ? []
      : await prisma.auditLog.findMany({
          where: { targetId: { in: [...ids] }, action: { in: ["post:request_changes", "page:request_changes"] } },
          orderBy: { createdAt: "asc" },
          select: { targetId: true, meta: true },
        });
  return new Map(
    entries.flatMap(({ targetId, meta }) => {
      const feedback = (meta as { feedback?: unknown } | null)?.feedback;
      return targetId && typeof feedback === "string" ? [[targetId, feedback] as const] : [];
    }),
  );
}
