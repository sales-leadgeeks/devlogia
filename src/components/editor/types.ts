import type { PostStatus } from "@prisma/client";

/** A post or page as the editor holds it: every text field is a string, never null. */
export type EditorPost = {
  id: string | null;
  authorId?: string | null;
  title: string;
  slug: string;
  summary: string;
  contentMdx: string;
  coverUrl: string;
  seoTitle: string;
  seoDescription: string;
  canonicalUrl: string;
  ogImageUrl: string;
  status: PostStatus;
  /** The language it is written in. */
  locale: string;
  tags: string[];
  /** The title of the series, or empty. */
  series: string;
  /** The part number as typed. */
  seriesPosition: string;
  publishedAt: string | null;
  updatedAt: string | null;
};

export type PersistedDraft = {
  snapshot: EditorPost;
  autosavedAt: string;
};

export type EditorConflict = {
  readonly serverPost: EditorPost;
  readonly message: string;
};

export type SaveState =
  | { readonly status: "idle" | "saving" | "saved" | "conflict" }
  | { readonly status: "error"; readonly message: string; readonly canRetry: boolean };
