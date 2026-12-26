/**
 * Which API responses a shared cache (CDN, reverse proxy) may store.
 *
 * `next.config.ts` puts PRIVATE_CACHE_CONTROL on every `/api/*` path except the ones below. Next
 * applies config headers before the handler runs and never lets the handler replace them, so a
 * route cannot become cacheable by accident. To make a route cacheable, add its path here AND set
 * `Cache-Control` in the handler. Only add routes whose response is identical for every visitor.
 */
export const PRIVATE_CACHE_CONTROL = "private, no-store";

export const PUBLIC_CACHEABLE_API_PATHS = [
  "/api/docs",
  "/api/docs/openapi.json",
  "/api/og",
  "/api/openapi.json",
  "/api/pages",
  "/api/posts",
  "/api/rss",
  "/api/sitemap",
] as const;

/** `source` pattern for `headers()` that matches every API path not listed as cacheable. */
export function privateApiSource() {
  const cacheable = PUBLIC_CACHEABLE_API_PATHS.map((path) =>
    path.slice("/api/".length).replaceAll(".", "\\."),
  ).join("|");
  return `/api/:path((?!(?:${cacheable})$).*)`;
}
