import { createHash } from "node:crypto";
import path from "node:path";

import { strFromU8, unzipSync } from "fflate";
import { parse as parseYaml } from "yaml";
import { z } from "zod";

import { toLocale } from "@/i18n/config";
import { convertText, createPause } from "@/lib/import/texts";
import { finishEntry, relinkEntries } from "@/lib/import/fields";
import { imageUrls, replaceImages } from "@/lib/import/links";
import { FILE_PREFIX, ImportFileError, type ImportContent, type ImportedFile, type ImportedTranslation, type ImportEntry } from "@/lib/import/types";

const TEXT_FILE = /\.(?:md|mdx|markdown)$/i;
const IMAGE_FILE = /\.(?:jpe?g|png|webp|avif|gif)$/i;
const AUTHORS_FILE = "data/authors.json";
const SERIES_FILE = "data/series.json";
const MAX_UNPACKED_BYTES = 300 * 1024 * 1024;
const MAX_FILES = 20_000;

type FrontMatter = Readonly<Record<string, unknown>>;

/** Files that tools add by themselves. */
const isJunk = (name: string) => /(?:^|\/)(?:__MACOSX|\.|node_modules\/)/.test(name) || /(?:^|\/)(?:readme|changelog|license|contributing)\.md$/i.test(name);

function unzip(bytes: Uint8Array) {
  let [total, count] = [0, 0];
  try {
    return unzipSync(bytes, {
      filter: ({ name, originalSize }) => {
        if (name.endsWith("/") || isJunk(name) || !(TEXT_FILE.test(name) || IMAGE_FILE.test(name) || name === AUTHORS_FILE || name === SERIES_FILE)) {
          return false;
        }
        total += originalSize;
        count += 1;
        if (total > MAX_UNPACKED_BYTES || count > MAX_FILES) {
          throw new ImportFileError("The archive is too large. Split it into several files.");
        }
        return true;
      },
    });
  } catch (error) {
    throw error instanceof ImportFileError ? error : new ImportFileError("The archive is damaged. Create it again.");
  }
}

function splitFrontMatter(source: string): { readonly fields: FrontMatter; readonly body: string; readonly isBroken: boolean } {
  const match = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(source);
  if (!match) {
    return { fields: {}, body: source.replace(/^\uFEFF/, ""), isBroken: false };
  }
  const body = source.slice(match[0].length);
  try {
    // No aliases: a few lines of them can grow to gigabytes.
    const fields: unknown = parseYaml(match[1], { maxAliasCount: 0 });
    return { fields: fields && typeof fields === "object" && !Array.isArray(fields) ? (fields as FrontMatter) : {}, body, isBroken: false };
  } catch {
    return { fields: {}, body, isBroken: true };
  }
}

/** The first of several names that has a text. Tools do not agree on names. */
function readText(fields: FrontMatter, ...names: readonly string[]) {
  for (const name of names) {
    const value = fields[name];
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
    if (typeof value === "number") {
      return String(value);
    }
  }
  return null;
}

function readList(fields: FrontMatter, ...names: readonly string[]) {
  return names.flatMap((name) => {
    const value = fields[name];
    return Array.isArray(value) ? value.map(String) : typeof value === "string" ? value.split(",") : [];
  });
}

function readDate(value: unknown) {
  const date = value instanceof Date ? value : typeof value === "string" || typeof value === "number" ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

/** `cover: { image: "a.png" }` is what Hugo themes use. */
function readCover(fields: FrontMatter) {
  const nested = [fields.cover, fields.image, fields.heroImage].find((value): value is FrontMatter => Boolean(value) && typeof value === "object");
  return (
    readText(fields, "coverUrl", "cover", "coverImage", "cover_image", "image", "heroImage", "featured_image", "thumbnail", "banner") ??
    (nested ? readText(nested, "image", "src", "url") : null)
  );
}

type Context = {
  readonly findFile: (from: string, target: string) => string | null;
  /** Email addresses by ID and by name, from an export of Devlogia. */
  readonly authors: ReadonlyMap<string, string>;
  /** Descriptions of series by title. */
  readonly series: ReadonlyMap<string, string>;
};

function readEntry(name: string, source: string, { findFile, authors, series: descriptions }: Context): [ImportEntry, translationOf: string | null] {
  const { fields, body, isBroken } = splitFrontMatter(source);
  const { contentMdx, notes, needsLook } = convertText(body, "markdown");
  const folder = path.posix.dirname(name);
  const baseName = path.posix.basename(name).replace(TEXT_FILE, "");
  // "2020-05-01-title.md" and "title/index.md" are both common.
  const [, fileDate, fileSlug] = /^(?:(\d{4}-\d\d-\d\d)-)?(.*)$/.exec(baseName === "index" ? path.posix.basename(folder) : baseName) ?? [];
  const heading = /^#[ \t]+(.+?)[ \t]*#*$/m.exec(contentMdx)?.[1];
  const title = readText(fields, "title") ?? heading ?? fileSlug.replaceAll("-", " ");
  const address = readText(fields, "slug", "permalink", "url")?.replace(/^https?:\/\/[^/]+/, "").replace(/\/+$/, "").split("/").pop();
  const status = readText(fields, "status")?.toLowerCase();
  // Nobody knows what the unreadable lines said. They may have said that this is a draft.
  const isDraft = isBroken || needsLook || fields.draft === true || fields.published === false || (status !== undefined && status !== "published");
  const isPage = [readText(fields, "type"), readText(fields, "layout")].includes("page") || /(?:^|\/)pages\//.test(name);

  const missing: string[] = [];
  const local = (url: string) => {
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(url)) {
      return url;
    }
    const found = findFile(name, url);
    if (!found) {
      missing.push(url);
    }
    return found ? FILE_PREFIX + found : url;
  };
  const cover = readCover(fields);
  const urls = new Map(imageUrls(contentMdx).map((url) => [url, local(url)]));

  const socialImage = readText(fields, "socialImage", "ogImage", "ogImageUrl");
  const author = readText(fields, "author");
  const authorEmail = [readText(fields, "authorId"), author].flatMap((value) => (value && authors.get(value)) || []).at(0) ?? null;
  const series = readText(fields, "series");
  const entry = finishEntry({
    kind: isPage ? "PAGE" : "POST",
    key: `markdown:${createHash("sha256").update(`${name}\n${title}`).digest("hex")}`,
    title,
    slug: address || fileSlug || null,
    summary: readText(fields, "summary", "description", "excerpt"),
    contentMdx: replaceImages(contentMdx, urls),
    coverUrl: cover && local(cover),
    seoTitle: readText(fields, "seoTitle"),
    seoDescription: readText(fields, "seoDescription"),
    canonicalUrl: readText(fields, "canonicalUrl", "canonical", "canonical_url"),
    ogImageUrl: socialImage && local(socialImage),
    isPublished: !isDraft,
    publishedAt: readDate(fields.publishedAt ?? fields.date ?? fields.pubDate ?? fields.pubDatetime ?? fields.published_at ?? fileDate),
    tags: readList(fields, "tags", "categories", "keywords"),
    authorEmail,
    comments: [],
    locale: toLocale(readText(fields, "locale", "lang", "language")?.slice(0, 2).toLowerCase()),
    sourceUrl: readText(fields, "url", "canonical", "canonicalUrl"),
    series: series ? { title: series.slice(0, 180), position: Number(readText(fields, "seriesPosition")) || null, description: descriptions.get(series) ?? null } : null,
    notes: [
      ...(isBroken ? ["The lines between --- at the top could not be read, so it becomes a draft."] : []),
      ...notes,
      ...(author && !authorEmail ? [`The file does not say who “${author.slice(0, 80)}” is, so it will belong to whoever starts the import.`] : []),
      ...(missing.length > 0 ? [`Pictures that are not in the archive: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? " and more" : ""}.`] : []),
    ],
  });
  return [entry, readText(fields, "translationOf")];
}

/** Puts translations into the entry they belong to. One whose original is missing stays on its own. */
function groupTranslations(read: ReadonlyArray<readonly [ImportEntry, translationOf: string | null]>): ImportEntry[] {
  const originals = new Map(read.flatMap(([entry, target]) => (!target && entry.kind === "POST" ? [[entry.slug, entry] as const] : [])));
  const groups = new Map<ImportEntry, ImportedTranslation[]>();
  const entries: ImportEntry[] = [];
  for (const [entry, target] of read) {
    const original = target ? originals.get(target) : undefined;
    if (!original || original.locale === entry.locale) {
      entries.push(entry);
      continue;
    }
    const { locale, title, summary, contentMdx, seoTitle, seoDescription, isPublished } = entry;
    const translation = { locale, title, summary, contentMdx, seoTitle, seoDescription, isPublished };
    groups.set(original, [...(groups.get(original) ?? []), translation]);
  }
  return entries.map((entry) => ({ ...entry, translations: groups.get(entry) ?? [] }));
}

function readAuthors(file: Uint8Array | undefined) {
  try {
    const authors = z.array(z.object({ id: z.string().optional(), name: z.string().nullable(), email: z.string() })).parse(JSON.parse(strFromU8(file!)));
    return new Map(authors.flatMap(({ id, name, email }) => [name, id].flatMap((key) => (key ? [[key, email.toLowerCase()] as const] : []))));
  } catch {
    return new Map<string, string>();
  }
}

function readSeries(file: Uint8Array | undefined) {
  try {
    const series = z.array(z.object({ title: z.string(), description: z.string().nullable() })).parse(JSON.parse(strFromU8(file!)));
    return new Map(series.flatMap(({ title, description }) => (description ? [[title, description] as const] : [])));
  } catch {
    return new Map<string, string>();
  }
}

/** Reads one Markdown file or a ZIP archive with Markdown files and pictures. */
export async function readMarkdown(bytes: Uint8Array, fileName: string): Promise<ImportContent> {
  const isArchive = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const files: Record<string, Uint8Array> = isArchive ? unzip(bytes) : { [path.posix.basename(fileName)]: bytes };
  const names = Object.keys(files).sort();
  const texts = names.filter((name) => TEXT_FILE.test(name));
  if (texts.length === 0) {
    throw new ImportFileError(isArchive ? "There are no Markdown files in this archive." : "Upload a Markdown file or a ZIP archive with Markdown files.");
  }

  const used = new Set<string>();
  /** Next to the file, or from the root of the site, which is often called "public" or "static". */
  const findFile = (from: string, target: string) => {
    let decoded = target.split(/[?#]/)[0];
    try {
      decoded = decodeURIComponent(decoded);
    } catch {
      // Not encoded.
    }
    const [root] = from.split("/");
    const candidates = decoded.startsWith("/")
      ? ["", "public", "static", "assets", root, `${root}/public`, `${root}/static`].map((folder) => path.posix.join(folder, decoded).replace(/^\//, ""))
      : [path.posix.join(path.posix.dirname(from), decoded), decoded.replace(/^\.\//, "")];
    const found = candidates.find((name) => Object.hasOwn(files, name) && IMAGE_FILE.test(name)) ?? null;
    if (found) {
      used.add(found);
    }
    return found;
  };

  const context = { findFile, authors: readAuthors(files[AUTHORS_FILE]), series: readSeries(files[SERIES_FILE]) };
  const read: Array<ReturnType<typeof readEntry>> = [];
  const pause = createPause();
  for (const name of texts) {
    await pause();
    read.push(readEntry(name, strFromU8(files[name]), context));
  }
  const entries = groupTranslations(read);
  const pictures: ImportedFile[] = [...used].map((name) => ({ path: name, bytes: files[name] }));
  return { siteUrl: null, isOwnExport: AUTHORS_FILE in files, entries: relinkEntries(entries), files: pictures, notes: [] };
}
