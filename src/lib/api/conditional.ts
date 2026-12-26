import { createHash } from "node:crypto";

/** JSON for a public, CDN-cacheable route, with an ETag so clients can revalidate cheaply. */
export function cacheableJson(
  request: Request,
  payload: unknown,
  options: { readonly cacheControl: string; readonly lastModified?: string | Date | null },
) {
  const body = JSON.stringify(payload);
  const etag = `"${createHash("sha256").update(body).digest("base64url")}"`;
  const headers = new Headers({ "Cache-Control": options.cacheControl, ETag: etag });
  if (options.lastModified) {
    headers.set("Last-Modified", new Date(options.lastModified).toUTCString());
  }

  const presented = request.headers.get("if-none-match")?.split(",").map((tag) => tag.trim().replace(/^W\//, ""));
  if (presented?.includes(etag)) {
    return new Response(null, { status: 304, headers });
  }

  headers.set("Content-Type", "application/json; charset=utf-8");
  return new Response(body, { headers });
}
