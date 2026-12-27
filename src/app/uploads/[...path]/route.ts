import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";

import { activeStorageProvider, resolveLocalUpload } from "@/lib/storage";

/**
 * Serves files written by the local storage driver. `next start` only serves what was in `public/`
 * at build time, so without this route every upload to a self-hosted instance would be a 404.
 */
const CONTENT_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  avif: "image/avif",
  gif: "image/gif",
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  flac: "audio/flac",
  wav: "audio/wav",
  pdf: "application/pdf",
  txt: "text/plain; charset=utf-8",
};

const missing = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

/** Browsers need byte ranges to seek in video and audio. Only the single-range form is supported. */
function parseRange(header: string | null, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header ?? "");
  if (!match || (!match[1] && !match[2])) {
    return null;
  }
  const start = match[1] ? Number(match[1]) : Math.max(size - Number(match[2]), 0);
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return start <= end && start < size ? { start, end } : "unsatisfiable";
}

export async function GET(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path: segments } = await params;
  const filePath = resolveLocalUpload(segments.join("/"));
  const contentType = CONTENT_TYPES[path.extname(segments.at(-1) ?? "").slice(1).toLowerCase()];
  if (!filePath || !contentType || activeStorageProvider() !== "stub") {
    return missing();
  }

  const file = await stat(filePath).catch(() => null);
  if (!file?.isFile()) {
    return missing();
  }

  const headers = new Headers({
    "Accept-Ranges": "bytes",
    // Object names are random and never reused, so the content behind a URL cannot change.
    "Cache-Control": "public, max-age=31536000, immutable",
    "Content-Type": contentType,
    "X-Content-Type-Options": "nosniff",
  });

  const range = parseRange(request.headers.get("range"), file.size);
  if (range === "unsatisfiable") {
    headers.set("Content-Range", `bytes */${file.size}`);
    return new Response(null, { status: 416, headers });
  }

  const { start, end } = range ?? { start: 0, end: file.size - 1 };
  headers.set("Content-Length", String(end - start + 1));
  if (range) {
    headers.set("Content-Range", `bytes ${start}-${end}/${file.size}`);
  }
  const stream = Readable.toWeb(createReadStream(filePath, { start, end })) as ReadableStream;
  return new Response(stream, { status: range ? 206 : 200, headers });
}
