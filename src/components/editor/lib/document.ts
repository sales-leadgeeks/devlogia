import type { PostStatus } from "@prisma/client";

import type { EditorPost } from "@/components/editor/types";
import type { ContentKind } from "@/lib/cms/lifecycle";
import { slugify } from "@/lib/utils";

/** A post or page the way the API and Prisma return it. */
type ContentRecord = {
  id: string;
  authorId?: string | null;
  title: string;
  slug: string;
  summary?: string | null;
  contentMdx: string;
  coverUrl?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  canonicalUrl?: string | null;
  ogImageUrl?: string | null;
  status: PostStatus;
  locale?: string;
  tags?: ReadonlyArray<string | { tag: { name: string } }>;
  series?: { title: string } | null;
  seriesPosition?: number | null;
  publishedAt: string | Date | null;
  updatedAt: string | Date;
};

const toIso = (value: string | Date | null) => (value ? new Date(value).toISOString() : null);

export function toEditorPost(record: ContentRecord): EditorPost {
  return {
    id: record.id,
    authorId: record.authorId ?? null,
    title: record.title,
    slug: record.slug,
    summary: record.summary ?? "",
    contentMdx: record.contentMdx,
    coverUrl: record.coverUrl ?? "",
    seoTitle: record.seoTitle ?? "",
    seoDescription: record.seoDescription ?? "",
    canonicalUrl: record.canonicalUrl ?? "",
    ogImageUrl: record.ogImageUrl ?? "",
    status: record.status,
    locale: record.locale ?? "en",
    tags: (record.tags ?? []).map((item) => (typeof item === "string" ? item : item.tag.name)),
    series: record.series?.title ?? "",
    seriesPosition: record.seriesPosition ? String(record.seriesPosition) : "",
    publishedAt: toIso(record.publishedAt),
    updatedAt: toIso(record.updatedAt),
  };
}

export const EMPTY_POST: EditorPost = {
  id: null,
  title: "",
  slug: "",
  summary: "",
  contentMdx: "",
  coverUrl: "",
  seoTitle: "",
  seoDescription: "",
  canonicalUrl: "",
  ogImageUrl: "",
  status: "DRAFT",
  locale: "en",
  tags: [],
  series: "",
  seriesPosition: "",
  publishedAt: null,
  updatedAt: null,
};

/** The fields a person edits, with the names shown when two versions are compared. */
export const EDITABLE_FIELDS = {
  title: "Title",
  slug: "Address",
  summary: "Summary",
  contentMdx: "Content",
  coverUrl: "Cover image",
  tags: "Tags",
  series: "Series",
  seriesPosition: "Part of the series",
  seoTitle: "SEO title",
  seoDescription: "SEO description",
  canonicalUrl: "Canonical URL",
  ogImageUrl: "Social image",
  locale: "Language",
} as const satisfies Partial<Record<keyof EditorPost, string>>;

export type EditableField = keyof typeof EDITABLE_FIELDS;

const PAGE_FIELDS: readonly EditableField[] = ["title", "slug", "contentMdx"];

export const editableFields = (kind: ContentKind) =>
  kind === "page" ? PAGE_FIELDS : (Object.keys(EDITABLE_FIELDS) as EditableField[]);

/** The API returns tags in alphabetical order, so their order carries no meaning. */
const comparable = (value: string | readonly string[]) => (typeof value === "string" ? value : [...value].sort().join());

/** Editable fields in which two versions differ. */
export function changedFields(kind: ContentKind, a: EditorPost, b: EditorPost) {
  return editableFields(kind).filter((field) => comparable(a[field]) !== comparable(b[field]));
}

const DEFAULT_TITLE = { post: "Untitled draft", page: "Untitled page" };

/** Undefined, and so not sent, while the title is only half typed. */
function toSeries({ series, seriesPosition }: EditorPost) {
  const title = series.trim();
  if (!title) {
    return null;
  }
  return title.length < 2 ? undefined : { title, position: seriesPosition ? Number(seriesPosition) : null };
}

/** What to send for saving. Half-typed titles and slugs are not sent, because the API refuses them. */
export function toPayload(kind: ContentKind, post: EditorPost, saved: EditorPost) {
  const title = post.title.trim();
  const slug = slugify(post.slug);
  const savedSlug = saved.id ? saved.slug : undefined;
  return {
    ...Object.fromEntries(editableFields(kind).map((field) => [field, post[field]])),
    ...(kind === "post" ? { series: toSeries(post), seriesPosition: undefined } : {}),
    title: title.length >= 3 ? title : DEFAULT_TITLE[kind],
    slug: slug.length >= 3 ? slug : savedSlug,
  };
}

/** True when saving would store something new. */
export function hasUnsavedChanges(kind: ContentKind, post: EditorPost, saved: EditorPost) {
  const { tags, ...payload } = toPayload(kind, post, saved) as Record<string, unknown>;
  const { tags: savedTags, ...savedPayload } = toPayload(kind, saved, saved) as Record<string, unknown>;
  return (
    JSON.stringify(payload) !== JSON.stringify(savedPayload) ||
    comparable((tags as string[]) ?? []) !== comparable((savedTags as string[]) ?? []) ||
    (post.status === "PUBLISHED" && post.publishedAt !== saved.publishedAt)
  );
}

/** Takes over what the server stored, except for the fields somebody changed since `sent`. */
export function rebase(kind: ContentKind, current: EditorPost, sent: EditorPost, stored: EditorPost): EditorPost {
  const kept = changedFields(kind, current, sent).map((field) => [field, current[field]]);
  const hasPlaceholderTitle = sent.title.trim().length < 3;
  const hasSameTags = comparable(current.tags) === comparable(stored.tags);
  return {
    ...stored,
    ...(hasPlaceholderTitle ? { title: current.title } : {}),
    // Keeps the order somebody is typing them in.
    ...(hasSameTags ? { tags: current.tags } : {}),
    ...Object.fromEntries(kept),
    publishedAt: current.publishedAt === sent.publishedAt ? stored.publishedAt : current.publishedAt,
  };
}

/** What the server calls something that was saved before it had a title, with a number if there are several. */
const DEFAULT_SLUG = new RegExp(`^(?:${Object.values(DEFAULT_TITLE).map(slugify).join("|")})(?:-\\d+)?$`);

/** The slug follows the title until somebody writes their own or the content is public. */
export function followTitle(post: EditorPost, title: string): Pick<EditorPost, "title" | "slug"> {
  const isOwn = post.slug && post.slug !== slugify(post.title) && !DEFAULT_SLUG.test(post.slug);
  const isLinked = !post.publishedAt && post.status !== "PUBLISHED" && !isOwn;
  return { title, slug: isLinked ? slugify(title) : post.slug };
}
