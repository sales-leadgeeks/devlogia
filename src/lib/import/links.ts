import { createHash } from "node:crypto";

import { postHref } from "@/lib/blog/links";
import type { ImportEntry } from "@/lib/import/types";

export const postPathOf = ({ kind, slug }: Pick<ImportEntry, "kind" | "slug">) => (kind === "POST" ? postHref(slug) : `/${slug}`);

export const fileKey = (name: string) => createHash("sha256").update(name).digest("hex");

/** The pictures of a Markdown text, as Markdown or as an element. */
const IMAGES = /(!\[(?:[^\]\\]|\\.)*\]\()(<[^>\n]+>|[^\s)]+)|(<img\b[^>]*?\bsrc=")([^"]+)(?=")/g;

export function imageUrls(markdown: string) {
  return [...new Set([...markdown.matchAll(IMAGES)].map(([, , inMarkdown, , inElement]) => (inMarkdown ?? inElement).replace(/^<|>$/g, "")))];
}

/** Replaces the addresses of pictures. Those that are not in the map stay. */
export function replaceImages(markdown: string, urls: ReadonlyMap<string, string>) {
  return markdown.replace(IMAGES, (match, open: string | undefined, inMarkdown: string | undefined, element: string | undefined, inElement: string | undefined) => {
    const next = urls.get((inMarkdown ?? inElement ?? "").replace(/^<|>$/g, ""));
    return next ? `${open ?? element}${next}` : match;
  });
}
