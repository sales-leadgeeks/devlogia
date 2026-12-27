import { startOfMonth } from "@/lib/ai/budget";
import { prisma } from "@/lib/prisma";
import { grantScope, type Role } from "@/lib/rbac";
import { readSettings } from "@/lib/settings";
import { addDays, startOfDay } from "@/lib/statistics/rollup";
import { roleOf } from "@/lib/users/admin";

type Group = { readonly name: string; readonly requests: number; readonly tokens: number };

export type PersonUsage = {
  readonly id: string;
  readonly name: string;
  readonly role: Role;
  /** Tokens since the first of the month. */
  readonly used: number;
  /** A limit of their own. Null uses the one in the settings. */
  readonly ownLimit: number | null;
};

const tokensOf = (sum: { tokensIn: number | null; tokensOut: number | null }) => (sum.tokensIn ?? 0) + (sum.tokensOut ?? 0);
const byTokens = (a: Group, b: Group) => b.tokens - a.tokens || a.name.localeCompare(b.name);

async function groupBy(field: "task" | "model", since: Date): Promise<Group[]> {
  const groups = await prisma.aIUsage.groupBy({
    by: [field],
    where: { createdAt: { gte: since } },
    _count: { _all: true },
    _sum: { tokensIn: true, tokensOut: true },
  });
  return groups.map((group) => ({ name: group[field], requests: group._count._all, tokens: tokensOf(group._sum) })).sort(byTokens);
}

/** Everybody who may use AI, with what they used this month. The largest use comes first. */
async function listPeople(now: Date): Promise<PersonUsage[]> {
  const [users, sums] = await Promise.all([
    prisma.user.findMany({
      where: { isActive: true },
      select: { id: true, name: true, email: true, aiMonthlyTokens: true, roles: { select: { role: { select: { name: true } } } } },
    }),
    prisma.aIUsage.groupBy({ by: ["userId"], where: { createdAt: { gte: startOfMonth(now) } }, _sum: { tokensIn: true, tokensOut: true } }),
  ]);
  const used = new Map(sums.map((sum) => [sum.userId, tokensOf(sum._sum)]));
  return users
    .map(({ id, name, email, aiMonthlyTokens, roles }) => ({
      id,
      name: name || email,
      role: roleOf({ roles }),
      used: used.get(id) ?? 0,
      ownLimit: aiMonthlyTokens,
    }))
    .filter(({ id, role, used }) => used > 0 || grantScope({ id, role }, "ai:use") !== "none")
    .sort((a, b) => b.used - a.used || a.name.localeCompare(b.name));
}

/** What AI was used for, and by whom. */
export async function aiUsageReport(days: number, now = new Date()) {
  const until = addDays(startOfDay(now), 1);
  const since = addDays(until, -days);
  const [settings, rows, tasks, models, people] = await Promise.all([
    readSettings("ai"),
    prisma.aIUsage.findMany({ where: { createdAt: { gte: since } }, select: { createdAt: true, tokensIn: true, tokensOut: true } }),
    groupBy("task", since),
    groupBy("model", since),
    listPeople(now),
  ]);
  const known = new Map<string, number>();
  for (const { createdAt, ...tokens } of rows) {
    const day = createdAt.toISOString().slice(0, 10);
    known.set(day, (known.get(day) ?? 0) + tokensOf(tokens));
  }
  const byDay = Array.from({ length: days }, (_, index) => {
    const day = addDays(since, index).toISOString().slice(0, 10);
    return { day, tokens: known.get(day) ?? 0 };
  });
  return {
    settings,
    byDay,
    tasks,
    models,
    people,
    requests: tasks.reduce((sum, { requests }) => sum + requests, 0),
    tokens: tasks.reduce((sum, { tokens }) => sum + tokens, 0),
  };
}
