import { prisma } from "@/lib/prisma";
import { can } from "@/lib/rbac";
import { readSettings } from "@/lib/settings";

/** Tokens used since the first of the month, and how many are allowed. Null means no limit. */
export type AIBudget = { readonly used: number; readonly limit: number | null };

export function startOfMonth(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

export async function getAIBudget(userId: string, now = new Date()): Promise<AIBudget> {
  const [settings, user, sum] = await Promise.all([
    readSettings("ai"),
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { aiMonthlyTokens: true } }),
    prisma.aIUsage.aggregate({ where: { userId, createdAt: { gte: startOfMonth(now) } }, _sum: { tokensIn: true, tokensOut: true } }),
  ]);
  return {
    used: (sum._sum.tokensIn ?? 0) + (sum._sum.tokensOut ?? 0),
    limit: user.aiMonthlyTokens ?? settings.monthlyTokens,
  };
}

export const isSpent = ({ used, limit }: AIBudget) => limit !== null && used >= limit;

type Person = NonNullable<Parameters<typeof can>[0]>;

/** Whoever sets the limit of the site sets every other one. Administrators change neither theirs nor their own. */
export const canChangeLimit = (actor: Person, target: Person) =>
  can(actor, "settings:manage") || (can(actor, "ai:manage") && !can(target, "settings:manage") && target.id !== actor.id);
