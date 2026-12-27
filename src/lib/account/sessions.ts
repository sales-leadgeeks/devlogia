import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { resolveHighestRole } from "@/lib/rbac";

/** Signing in again once a month is the price for sessions that end by themselves. */
export const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
/** `lastSeenAt` is for people, not for security, so writing it every few minutes is enough. */
const SEEN_INTERVAL_MS = 5 * 60_000;

export type ClientInfo = { readonly userAgent: string | null; readonly ipAddress: string | null };

export async function createSession(userId: string, client: ClientInfo) {
  const session = await prisma.userSession.create({
    data: {
      userId,
      userAgent: client.userAgent?.slice(0, 255) ?? null,
      ipAddress: client.ipAddress?.slice(0, 64) ?? null,
      expiresAt: new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000),
    },
    select: { id: true, user: { select: { tokenVersion: true } } },
  });
  return { sessionId: session.id, tokenVersion: session.user.tokenVersion };
}

type SessionClaims = { readonly userId: string; readonly sessionId: string; readonly tokenVersion: number };

/** The account behind a session token, or null when either has ended in the meantime. */
export async function loadSession({ userId, sessionId, tokenVersion }: SessionClaims) {
  const session = await prisma.userSession.findUnique({
    where: { id: sessionId },
    select: {
      userId: true,
      expiresAt: true,
      lastSeenAt: true,
      user: {
        select: {
          id: true,
          email: true,
          name: true,
          isActive: true,
          tokenVersion: true,
          roles: { select: { role: { select: { name: true } } } },
        },
      },
    },
  });
  const now = new Date();
  if (
    !session ||
    session.userId !== userId ||
    session.expiresAt <= now ||
    !session.user.isActive ||
    session.user.tokenVersion !== tokenVersion
  ) {
    return null;
  }

  const seenBefore = new Date(now.getTime() - SEEN_INTERVAL_MS);
  if (session.lastSeenAt < seenBefore) {
    await prisma.userSession.updateMany({
      where: { id: sessionId, lastSeenAt: { lt: seenBefore } },
      data: { lastSeenAt: now },
    });
  }

  const { user } = session;
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: resolveHighestRole(user.roles.map(({ role }) => role.name.toLowerCase())),
  };
}

export const listSessions = (userId: string) =>
  prisma.userSession.findMany({
    where: { userId, expiresAt: { gt: new Date() } },
    orderBy: { lastSeenAt: "desc" },
    select: { id: true, userAgent: true, ipAddress: true, createdAt: true, lastSeenAt: true },
    take: 50,
  });

/** Ends one session, or all except one. */
export async function endSessions(
  db: Pick<Prisma.TransactionClient, "userSession">,
  userId: string,
  which: { readonly id: string } | { readonly except?: string } = {},
) {
  const { count } = await db.userSession.deleteMany({
    where: { userId, ...("id" in which ? { id: which.id } : which.except ? { id: { not: which.except } } : {}) },
  });
  return count;
}

/** Ends every session, including tokens whose session row might be missing for whatever reason. */
export async function signOutEverywhere(tx: Prisma.TransactionClient, userId: string) {
  await tx.user.update({ where: { id: userId }, data: { tokenVersion: { increment: 1 } } });
  return endSessions(tx, userId);
}

/** "Firefox on Windows": enough to recognize a device in a list. */
export function describeUserAgent(userAgent: string | null) {
  if (!userAgent) {
    return "Unknown device";
  }
  const browsers: ReadonlyArray<[RegExp, string]> = [
    [/Edg(e|A|iOS)?\//, "Edge"],
    [/OPR\/|Opera/, "Opera"],
    [/SamsungBrowser\//, "Samsung Internet"],
    [/Firefox\/|FxiOS\//, "Firefox"],
    [/Chrome\/|CriOS\//, "Chrome"],
    [/Safari\//, "Safari"],
  ];
  const systems: ReadonlyArray<[RegExp, string]> = [
    [/iPhone|iPad|iPod/, "iOS"],
    [/Android/, "Android"],
    [/Windows/, "Windows"],
    [/Mac OS X|Macintosh/, "macOS"],
    [/CrOS/, "ChromeOS"],
    [/Linux/, "Linux"],
  ];
  const find = (list: typeof browsers) => list.find(([pattern]) => pattern.test(userAgent))?.[1];
  const browser = find(browsers) ?? "Unknown browser";
  const system = find(systems);
  return system ? `${browser} on ${system}` : browser;
}
