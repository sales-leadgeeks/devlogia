/**
 * All security headers, in one place. `next.config.ts` sends STATIC_SECURITY_HEADERS with every
 * response, files included. The proxy adds the Content-Security-Policy, because that depends on the
 * page and on environment variables that are only known at run time.
 */

export const STATIC_SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
  "Cross-Origin-Opener-Policy": "same-origin",
};

/** Runs code samples from articles. See `src/app/sandbox/route.ts`. */
export const SANDBOX_PATH = "/sandbox";

/** Sets `data-theme` before the first paint. It is inline, so strict pages allow it by its hash. */
export const THEME_SCRIPT = `(()=>{var r=document.documentElement;try{var t=localStorage.getItem("devlogia-theme");if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";r.dataset.theme=t}catch(e){r.dataset.theme="light"}})()`;
/** SHA-256 of THEME_SCRIPT. A test fails when they do not match. */
export const THEME_SCRIPT_HASH = "6PJSi4bVdw0Jr3/PBf/7NKxke1vt+AXmiV2KpHpKyUA=";

/**
 * Pages that are rendered for every request, so that each response can carry its own nonce. These are
 * the pages where somebody is signed in or looks at content nobody has approved.
 */
const NONCE_PATHS = ["/admin", "/internal", "/preview"];

export const usesNonce = (pathname: string) =>
  NONCE_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));

function originOf(url: string | undefined) {
  return url && URL.canParse(url) ? new URL(url).origin : null;
}

function analyticsOrigin() {
  const provider = process.env.ANALYTICS_PROVIDER?.trim().toLowerCase();
  if (!provider) {
    return null;
  }
  return originOf(process.env.ANALYTICS_SCRIPT_URL?.trim()) ?? (provider === "plausible" ? "https://plausible.io" : null);
}

/**
 * The Content-Security-Policy of a page.
 *
 * With a nonce, only scripts of this response run. Pages without one are static or cached: they are
 * rendered once for many visitors, and Next.js puts the page data into inline scripts that differ
 * from page to page, so neither a nonce nor a list of hashes is possible. Those pages allow inline
 * script elements, but no inline event handlers and no `eval`. What authors write is reduced to
 * harmless markup before (`mdx-sanitize.ts`).
 */
export function contentSecurityPolicy(pathname: string, nonce?: string) {
  // Data and files. Opened directly, they must not run anything. NextAuth has pages of its own.
  const isData = pathname.startsWith("/api/") && !pathname.startsWith("/api/auth/");
  if (isData || pathname.startsWith("/uploads/")) {
    const policy = "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'";
    // A sandboxed PDF stays blank, and uploads are never HTML.
    return isData ? `${policy}; sandbox` : policy;
  }

  const isDevelopment = process.env.NODE_ENV === "development";
  const analytics = analyticsOrigin();
  const scripts = [
    "'self'",
    ...(nonce ? [`'nonce-${nonce}'`, `'sha256-${THEME_SCRIPT_HASH}'`] : ["'unsafe-inline'"]),
    ...(analytics && !nonce ? [analytics] : []),
    // React and the development server need these to show errors and reload.
    ...(isDevelopment ? ["'unsafe-eval'"] : []),
  ];
  const connections = [
    "'self'",
    ...(analytics && !nonce ? [analytics] : []),
    ...(originOf(process.env.NEXT_PUBLIC_SENTRY_DSN) ? [originOf(process.env.NEXT_PUBLIC_SENTRY_DSN)] : []),
    ...(isDevelopment ? ["ws:", "wss:"] : []),
  ];

  const directives = [
    "default-src 'self'",
    `script-src ${scripts.join(" ")}`,
    "script-src-attr 'none'",
    // Style attributes are everywhere in React. They cannot run code.
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    // Articles may show images and play media from any secure address.
    "img-src 'self' https: data: blob:",
    "media-src 'self' https: blob:",
    `connect-src ${connections.join(" ")}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ];
  if (process.env.CSP_REPORT_URI) {
    directives.push(`report-uri ${process.env.CSP_REPORT_URI}`);
  }
  return directives.join("; ");
}
