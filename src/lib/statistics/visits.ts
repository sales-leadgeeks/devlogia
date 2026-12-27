import { createHash, randomBytes } from "node:crypto";

import { isSitePageSlug } from "@/content/site-pages";
import { splitLocale } from "@/i18n/config";
import { publiclyVisible } from "@/lib/cms/visibility";
import { prisma } from "@/lib/prisma";
import { clientAddress } from "@/lib/ratelimit";
import { siteConfig } from "@/lib/seo";

/**
 * Counting visits without watching people. A visitor gets a code made of the network address, the
 * browser and a secret of the day. The secret is random, exists once, and is replaced on the next
 * day, so afterwards nobody, not even with the database and all other secrets, can tell who a code
 * was or connect two days.
 */

const SECRET_KEY = "visitor-secret";
const today = (now: Date) => now.toISOString().slice(0, 10);

type DaySecret = { readonly day: string; readonly secret: string };
let cached: DaySecret | null = null;

async function daySecret(now: Date): Promise<string> {
  const day = today(now);
  if (cached?.day === day) {
    return cached.secret;
  }
  const stored = async () => prisma.siteSetting.findUnique({ where: { key: SECRET_KEY } });
  const row = await stored();
  if ((row?.value as DaySecret | undefined)?.day !== day) {
    const value = { day, secret: randomBytes(32).toString("base64url") };
    // Of several servers that find an old secret, one replaces it. The others read what it wrote.
    await (row
      ? prisma.siteSetting.updateMany({ where: { key: SECRET_KEY, updatedAt: row.updatedAt }, data: { value } })
      : prisma.siteSetting.createMany({ data: [{ key: SECRET_KEY, value }], skipDuplicates: true }));
  }
  cached = (await stored())!.value as DaySecret;
  return cached.secret;
}

export async function visitorCode(request: Request, now = new Date()) {
  const identity = [await daySecret(now), clientAddress(request.headers) ?? "", request.headers.get("user-agent") ?? ""];
  return createHash("sha256").update(identity.join("\n")).digest("base64url").slice(0, 22);
}

/** Programs that say what they are. Others do not run the script that reports a visit. */
const BOTS = /bot|crawl|spider|slurp|preview|headless|lighthouse|monitor|curl|wget|python|axios|node-fetch|okhttp|facebookexternalhit|embed/i;

/** Staff read their own articles all day. Only they have accounts. */
const SESSION_COOKIE = /(?:^|;\s*)(?:__Secure-)?next-auth\.session-token=/;

export function isCountable(request: Request) {
  const agent = request.headers.get("user-agent") ?? "";
  const asksNotToBeCounted = request.headers.get("dnt") === "1" || request.headers.get("sec-gpc") === "1";
  return agent !== "" && !BOTS.test(agent) && !asksNotToBeCounted && !SESSION_COOKIE.test(request.headers.get("cookie") ?? "");
}

const SECTIONS = /^\/(?:|search|subscribe|contact|cookies|api-docs|blog|blog\/(?:page|tags|series|authors|archive|saved)(?:\/.*)?|developers(?:\/.*)?)$/;

/** What was visited, or null for an address without a page: otherwise anybody could fill the statistics with nonsense. */
async function resolvePage(pathname: string) {
  const path = splitLocale(pathname).path.replace(/(.)\/+$/, "$1");
  if (path.length > 191) {
    return null;
  }
  if (SECTIONS.test(path)) {
    return { path, postId: null };
  }
  const [, section, slug, ...rest] = path.split("/");
  if (section === "blog" && slug && rest.length === 0) {
    const post = await prisma.post.findFirst({ where: { slug, ...publiclyVisible() }, select: { id: true } });
    return post && { path, postId: post.id };
  }
  const isPage = !slug && (isSitePageSlug(section) || (await prisma.page.count({ where: { slug: section, ...publiclyVisible() } })) > 0);
  return isPage ? { path, postId: null } : null;
}

const ownHost = new URL(siteConfig.url).hostname.replace(/^www\./, "");

/** "google.com", or null for visits from this site and for what is no host name. */
export function readReferrer(referrer: string | null | undefined) {
  if (!referrer || !URL.canParse(referrer)) {
    return null;
  }
  const { protocol, hostname } = new URL(referrer);
  const host = hostname.toLowerCase().replace(/^(?:www|m|l|lm)\./, "");
  return /^https?:$/.test(protocol) && host.includes(".") && host !== ownHost ? host.slice(0, 120) : null;
}

type View = { readonly id: string; readonly path: string; readonly referrer?: string | null };

export async function recordView(request: Request, { id, path, referrer }: View, now = new Date()) {
  const page = isCountable(request) ? await resolvePage(path) : null;
  if (page) {
    const visitor = await visitorCode(request, now);
    // The same report twice is one visit.
    await prisma.pageView.createMany({ data: [{ id, ...page, visitor, referrer: readReferrer(referrer), createdAt: now }], skipDuplicates: true });
  }
}

const DAY_MS = 86_400_000;

type Leave = { readonly id: string; readonly depth: number; readonly seconds: number };

/** How far a visitor got. Comes again when they return to the page, so only more counts. */
export async function recordLeave({ id, depth, seconds }: Leave, now = new Date()) {
  const recent = { id, createdAt: { gte: new Date(now.getTime() - DAY_MS) } };
  await Promise.all([
    prisma.pageView.updateMany({ where: { ...recent, depth: { lt: depth } }, data: { depth } }),
    prisma.pageView.updateMany({ where: { ...recent, seconds: { lt: seconds } }, data: { seconds } }),
  ]);
}
