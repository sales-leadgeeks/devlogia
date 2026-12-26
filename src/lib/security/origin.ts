import { siteConfig } from "@/lib/seo";

const SAFE_METHODS = ["GET", "HEAD", "OPTIONS"];

/**
 * True when another website made this browser send the request. Browsers add `Origin` to every
 * request that changes something, and pages cannot forge it. Requests without it do not come from a
 * browser, so there are no cookies somebody else could abuse.
 *
 * Session cookies are `SameSite=Lax` and are not sent along with such requests anyway. This is the
 * second line of defense, and it also covers routes that work without a session.
 */
export function isCrossSiteWrite(request: Request) {
  if (SAFE_METHODS.includes(request.method)) {
    return false;
  }
  const origin = request.headers.get("origin");
  if (!origin) {
    return request.headers.get("sec-fetch-site") === "cross-site";
  }
  // The address the visitor sees. Behind a proxy that is the forwarded host.
  const hosts = [
    request.headers.get("x-forwarded-host"),
    request.headers.get("host"),
    new URL(request.url).host,
    new URL(siteConfig.url).host,
  ];
  // Sandboxed frames and some redirects send "null".
  return !URL.canParse(origin) || !hosts.includes(new URL(origin).host);
}
