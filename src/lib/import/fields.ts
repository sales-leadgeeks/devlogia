import { postPathOf } from "@/lib/import/links";
import type { ImportEntry } from "@/lib/import/types";
import { slugify } from "@/lib/utils";
import { RESERVED_SLUGS } from "@/lib/validations/page";
import { RESERVED_POST_SLUGS } from "@/lib/validations/post";

type RawEntry = Omit<ImportEntry, "slug" | "publishedAt" | "notes" | "title"> & {
  readonly title: string;
  readonly slug: string | null;
  readonly publishedAt: Date | null;
  readonly notes: readonly string[];
};

const cut = (text: string | null, max: number) => {
  const trimmed = text?.replace(/\s+/g, " ").trim() || null;
  return trimmed && trimmed.length > max ? `${trimmed.slice(0, max - 1).trimEnd()}…` : trimmed;
};

function readSlug(kind: ImportEntry["kind"], slug: string | null, title: string, key: string) {
  let decoded = slug ?? "";
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // Not encoded.
  }
  const candidate = slugify(decoded) || slugify(title);
  if (candidate.length < 3) {
    return `imported-${slugify(key).slice(-24) || "post"}`;
  }
  // The site itself uses these addresses.
  return (kind === "POST" ? RESERVED_POST_SLUGS : RESERVED_SLUGS).includes(candidate) ? `${candidate}-1` : candidate;
}

/** Brings an entry into the limits of our own fields and says what was changed. */
export function finishEntry(raw: RawEntry): ImportEntry {
  const title = cut(raw.title, 180) ?? "Untitled";
  const isFuture = raw.publishedAt !== null && raw.publishedAt > new Date();
  const canonicalUrl = raw.canonicalUrl && raw.canonicalUrl.length <= 512 && /^https?:\/\//i.test(raw.canonicalUrl) && URL.canParse(raw.canonicalUrl) ? raw.canonicalUrl : null;
  const notes = [
    ...raw.notes,
    ...(canonicalUrl && raw.kind === "POST" ? [`Search engines are told that the original is at ${canonicalUrl}.`] : []),
    ...(raw.title.trim() ? [] : ["It has no title."]),
    ...(raw.contentMdx.trim() ? [] : ["It has no text."]),
    ...(isFuture ? ["Its date is in the future, so it becomes a draft."] : []),
  ];
  return {
    ...raw,
    title,
    slug: readSlug(raw.kind, raw.slug, title, raw.key),
    summary: cut(raw.summary, 320),
    seoTitle: cut(raw.seoTitle, 180),
    seoDescription: cut(raw.seoDescription, 500),
    canonicalUrl,
    isPublished: raw.isPublished && !isFuture && raw.contentMdx.trim() !== "",
    publishedAt: raw.publishedAt && !isFuture ? raw.publishedAt.toISOString() : null,
    tags: [...new Set(raw.tags.map((tag) => cut(tag, 100)).filter((tag): tag is string => tag !== null))].slice(0, 30),
    notes,
  };
}

/** Links that led to another imported entry on the old site lead to its new address. */
export function relinkEntries(entries: readonly ImportEntry[]): ImportEntry[] {
  const paths = new Map(entries.flatMap((entry) => (entry.sourceUrl ? [[linkKey(entry.sourceUrl), postPathOf(entry)] as const] : [])));
  return entries.map((entry) => ({
    ...entry,
    contentMdx: entry.contentMdx.replace(/(\]\()(https?:\/\/[^\s)#]+)(#[^\s)]*)?/g, (match, open: string, url: string, hash = "") => {
      const path = paths.get(linkKey(url));
      return path ? `${open}${path}${hash}` : match;
    }),
  }));
}

/** Addresses that differ only in the protocol, `www` or a slash at the end are the same. */
export function linkKey(url: string) {
  if (!URL.canParse(url)) {
    return url;
  }
  const { hostname, pathname, search } = new URL(url);
  return `${hostname.replace(/^www\./, "")}${pathname.replace(/\/+$/, "")}${search}`.toLowerCase();
}
