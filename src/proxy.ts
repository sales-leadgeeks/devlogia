import { getToken } from "next-auth/jwt";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { decideLocale, type LocaleDecision } from "@/i18n/routing";
import { PUBLIC_ADMIN_PAGES } from "@/lib/auth/public-pages";
import { isBetaModuleEnabled, resolveBetaModule } from "@/lib/feature-flags";
import { logger } from "@/lib/logger";
import { authSecret } from "@/lib/security/auth-secret";
import { contentSecurityPolicy, SANDBOX_PATH, usesNonce } from "@/lib/security/headers";

/** Files that Next.js serves by itself need no decision. Their headers come from `next.config.ts`. */
export const config = { matcher: ["/((?!_next/static/|_next/image).*)"] };

const isUnder = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);
const jsonError = (error: string, status: number) => NextResponse.json({ error }, { status });

/** Paths that keep working while the site is in maintenance mode. */
const MAINTENANCE_EXCEPTIONS = ["/api", "/admin", "/_next", "/maintenance", "/uploads"];

/** An answer that ends the request here, or null to go on to the page or route. */
async function decide(request: NextRequest, locale: LocaleDecision): Promise<NextResponse | null> {
  const { pathname, search } = request.nextUrl;

  const betaModule = resolveBetaModule(pathname);
  if (betaModule && !isBetaModuleEnabled(betaModule)) {
    return pathname.startsWith("/api/") ? jsonError("Not Found", 404) : new NextResponse(null, { status: 404 });
  }

  if (
    process.env.MAINTENANCE_MODE === "true" &&
    !MAINTENANCE_EXCEPTIONS.some((prefix) => isUnder(pathname, prefix)) &&
    !pathname.startsWith("/favicon")
  ) {
    const maintenanceUrl = new URL("/maintenance", request.url);
    maintenanceUrl.searchParams.set("from", pathname);
    return NextResponse.rewrite(maintenanceUrl);
  }

  if (locale.type === "redirect") {
    return NextResponse.redirect(new URL(locale.pathname + search, request.url), 308);
  }

  const isAdminApi = isUnder(pathname, "/api/admin");
  const isAdminPage = isUnder(pathname, "/admin") && !(PUBLIC_ADMIN_PAGES as readonly string[]).includes(pathname);
  if (!isAdminApi && !isAdminPage) {
    return null;
  }

  const secret = authSecret();
  if (!secret) {
    logger.error("No AUTH_SECRET or NEXTAUTH_SECRET configured");
    return isAdminApi
      ? jsonError("Server configuration error", 500)
      : NextResponse.redirect(new URL("/admin/login", request.url));
  }

  // Only a quick look at the cookie. Pages and API routes load the session behind it, which may
  // have ended since. The login page does the same, so an ended session cannot cause a redirect loop.
  if (await getToken({ req: request, secret })) {
    return null;
  }
  if (isAdminApi) {
    return jsonError("Unauthorized", 401);
  }
  const loginUrl = new URL("/admin/login", request.url);
  loginUrl.searchParams.set("callbackUrl", pathname + search);
  return NextResponse.redirect(loginUrl);
}

export default async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const presentedId = request.headers.get("x-request-id") ?? "";
  // The ID ends up in logs, so it has to look like one.
  const requestId = /^[\w.:-]{1,128}$/.test(presentedId) ? presentedId : crypto.randomUUID();
  const nonce = usesNonce(pathname) ? btoa(crypto.randomUUID()) : undefined;
  const policy = contentSecurityPolicy(pathname, nonce);

  const locale = decideLocale(pathname);
  let response = await decide(request, locale);
  if (!response) {
    const headers = new Headers(request.headers);
    headers.set("x-request-id", requestId);
    // Never taken from the client. Next.js reads the nonce for its own scripts from this header.
    headers.delete("content-security-policy");
    if (nonce) {
      headers.set("content-security-policy", policy);
    }
    if (locale.type === "rewrite") {
      const target = request.nextUrl.clone();
      target.pathname = locale.pathname;
      response = NextResponse.rewrite(target, { request: { headers } });
    } else {
      response = NextResponse.next({ request: { headers } });
    }
  }

  // The sandbox has a policy of its own, which a second one would only break.
  if (pathname !== SANDBOX_PATH) {
    response.headers.set("Content-Security-Policy", policy);
  }
  response.headers.set("x-request-id", requestId);
  return response;
}
