import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";

import { PUBLIC_ADMIN_PAGES } from "@/lib/auth/public-pages";
import { isBetaModuleEnabled, resolveBetaModule } from "@/lib/feature-flags";

// Logger and metrics are not edge-compatible, disabled for now
// import { createRequestLogger } from "@/lib/logger";
// import { recordRequestMetrics } from "@/lib/metrics";

const isDevelopmentLike =
  process.env.NODE_ENV !== "production" || process.env.CI === "true";

const scriptSources = ["'self'", "'unsafe-inline'"];
const connectSources = ["'self'", "https:"];

if (isDevelopmentLike) {
  scriptSources.push("'unsafe-eval'");
  connectSources.push("ws:", "wss:");
}

const cspDirectives = [
  "default-src 'self'",
  "img-src 'self' https: data:",
  "media-src 'self' https:",
  `script-src ${scriptSources.join(" ")}`,
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  `connect-src ${connectSources.join(" ")}`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
];

const cspReportUri = process.env.CSP_REPORT_URI;
if (cspReportUri) {
  cspDirectives.push(`report-uri ${cspReportUri}`);
}

const securityHeaders: Record<string, string> = {
  "Content-Security-Policy": cspDirectives.join("; "),
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
};

function applySecurityHeaders(response: NextResponse, requestId: string) {
  Object.entries(securityHeaders).forEach(([key, value]) => {
    response.headers.set(key, value);
  });
  response.headers.set("x-request-id", requestId);
}

export default async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
  let response: NextResponse | null = null;

  try {
    const betaModule = resolveBetaModule(pathname);
    if (betaModule && !isBetaModuleEnabled(betaModule)) {
      response = pathname.startsWith("/api/")
        ? NextResponse.json({ error: "Not Found" }, { status: 404 })
        : new NextResponse(null, { status: 404 });
      return response;
    }

    const isAdminPage = pathname.startsWith("/admin");
    const isAdminApi = pathname.startsWith("/api/admin");
    const isPublicAdminPage = (PUBLIC_ADMIN_PAGES as readonly string[]).includes(pathname);
    const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
    const requiresAuth = (isAdminPage && !isPublicAdminPage) || isAdminApi;

    if (requiresAuth && !secret) {
      console.error("[Proxy] No AUTH_SECRET or NEXTAUTH_SECRET configured");
      response = isAdminApi
        ? NextResponse.json(
            { error: "Server configuration error" },
            { status: 500 },
          )
        : NextResponse.redirect(new URL("/admin/login", request.url));
      return response;
    }

    const token =
      secret && requiresAuth
        ? await getToken({ req: request, secret })
        : null;

    if (process.env.MAINTENANCE_MODE === "true") {
      const maintenanceAllowed =
        pathname.startsWith("/api") ||
        pathname.startsWith("/admin") ||
        pathname.startsWith("/_next") ||
        pathname.startsWith("/maintenance") ||
        pathname.startsWith("/favicon");

      if (!maintenanceAllowed) {
        const maintenanceUrl = new URL("/maintenance", request.url);
        maintenanceUrl.searchParams.set("from", pathname);
        response = NextResponse.rewrite(maintenanceUrl);
        return response;
      }
    }

    // Only a quick look at the cookie. Pages and API routes load the session behind it, which may
    // have ended since. The login page does the same, so an ended session cannot cause a redirect loop.
    if (requiresAuth) {
      if (!token) {
        if (isAdminApi) {
          response = NextResponse.json(
            { error: "Unauthorized" },
            { status: 401 },
          );
          return response;
        }
        const loginUrl = new URL("/admin/login", request.url);
        loginUrl.searchParams.set(
          "callbackUrl",
          request.nextUrl.pathname + request.nextUrl.search,
        );
        response = NextResponse.redirect(loginUrl);
        return response;
      }
    }

    response = NextResponse.next();
    return response;
  } finally {
    if (response) {
      applySecurityHeaders(response, requestId);
      // Logging and metrics temporarily disabled - not edge-compatible
    }
  }
}
