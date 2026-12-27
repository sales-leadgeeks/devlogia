import type { ImportItemKind, ImportSource } from "@prisma/client";

import type { Locale } from "@/i18n/config";

export type ImportedComment = {
  /** Its number in the old system, for replies. */
  readonly id: string;
  readonly parentId: string | null;
  readonly name: string;
  readonly email: string;
  readonly date: string;
  readonly text: string;
};

export type ImportedTranslation = Pick<ImportEntry, "locale" | "title" | "summary" | "contentMdx" | "seoTitle" | "seoDescription" | "isPublished">;

/** A post or page of another system in our own form. */
export type ImportEntry = {
  readonly kind: ImportItemKind;
  /** The same every time the same entry is imported. */
  readonly key: string;
  readonly title: string;
  readonly slug: string;
  readonly summary: string | null;
  readonly contentMdx: string;
  readonly coverUrl: string | null;
  readonly seoTitle: string | null;
  readonly seoDescription: string | null;
  /** Where the original is, when this is a copy of it. */
  readonly canonicalUrl?: string | null;
  readonly ogImageUrl?: string | null;
  readonly isPublished: boolean;
  readonly publishedAt: string | null;
  readonly tags: readonly string[];
  readonly authorEmail: string | null;
  readonly comments: readonly ImportedComment[];
  readonly locale: Locale;
  readonly series?: { readonly title: string; readonly position: number | null; readonly description?: string | null } | null;
  readonly translations?: readonly ImportedTranslation[];
  /** Its address on the old site. Links between imported posts are changed to the new addresses. */
  readonly sourceUrl: string | null;
  /** What a person should look at. */
  readonly notes: readonly string[];
};

export type ImportedFile = { readonly path: string; readonly bytes: Uint8Array };

/** Everything a file contains. */
export type ImportContent = {
  readonly siteUrl: string | null;
  /** Written by this program, maybe by this very site. */
  readonly isOwnExport?: boolean;
  readonly entries: readonly ImportEntry[];
  /** Pictures that came along in the archive. Texts refer to them as `import:<path>`. */
  readonly files: readonly ImportedFile[];
  readonly notes: readonly string[];
};

/** The file is not what it should be. The message is for the person who uploaded it. */
export class ImportFileError extends Error {}

export const SOURCE_NAMES: Record<ImportSource, string> = {
  WORDPRESS: "WordPress",
  GHOST: "Ghost",
  MARKDOWN: "Markdown files",
};

/** On entries whose address something else has here. */
export const TAKEN_NOTE = "Its address is taken here already.";

/** Starts the address of a picture from the archive. */
export const FILE_PREFIX = "import:";
