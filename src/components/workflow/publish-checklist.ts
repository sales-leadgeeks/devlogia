import type { ContentKind } from "@/lib/cms/lifecycle";

type CheckedContent = {
  readonly title: string;
  readonly summary: string;
  readonly contentMdx: string;
  readonly coverUrl: string;
  readonly tags: readonly string[];
  readonly seoTitle: string;
  readonly seoDescription: string;
};

export type ChecklistItem = {
  readonly id: string;
  readonly label: string;
  readonly isDone: boolean;
  /** What to do about it. */
  readonly hint: string;
  /** Publishing makes no sense without it. Everything else is advice. */
  readonly isRequired?: boolean;
};

const IMAGE = /!\[([^\]]*)\]\([^)]+\)/g;
const CODE = /```[\s\S]*?```|`[^`\n]*`/g;

/** Images in Markdown whose alternative text is empty. Code samples do not count. */
export function countImagesWithoutAlt(markdown: string) {
  return [...markdown.replace(CODE, "").matchAll(IMAGE)].filter(([, alt]) => !alt.trim()).length;
}

/** What to look at before something goes live. */
export function publishChecklist(kind: ContentKind, content: CheckedContent): ChecklistItem[] {
  const searchTitle = content.seoTitle.trim() || content.title.trim();
  const searchDescription = content.seoDescription.trim() || content.summary.trim();
  const imagesWithoutAlt = countImagesWithoutAlt(content.contentMdx);

  const items: ChecklistItem[] = [
    {
      id: "title",
      label: "It has a title",
      isDone: content.title.trim().length >= 3,
      hint: "Write a title of at least three characters.",
      isRequired: true,
    },
    {
      id: "content",
      label: "It has content",
      isDone: content.contentMdx.trim().length > 0,
      hint: "There is nothing to read yet.",
      isRequired: true,
    },
    {
      id: "alt",
      label: "Every image has a description",
      isDone: imagesWithoutAlt === 0,
      hint: `${imagesWithoutAlt} ${imagesWithoutAlt === 1 ? "image has" : "images have"} no alternative text. Screen readers cannot describe them.`,
    },
  ];
  if (kind === "page") {
    return items;
  }

  return [
    ...items,
    {
      id: "summary",
      label: "It has a summary",
      isDone: content.summary.trim().length > 0,
      hint: "The summary appears in lists, feeds and search results.",
    },
    {
      id: "search-title",
      label: "The title fits in search results",
      isDone: searchTitle.length <= 60,
      hint: `${searchTitle.length} characters. Search engines cut titles at about 60. You can set a shorter SEO title.`,
    },
    {
      id: "search-description",
      label: "The description fits in search results",
      isDone: searchDescription.length >= 50 && searchDescription.length <= 160,
      hint: `${searchDescription.length} characters. Between 50 and 160 works best.`,
    },
    {
      id: "cover",
      label: "It has a cover image",
      isDone: content.coverUrl.trim().length > 0,
      hint: "Without one, shared links show a generated image.",
    },
    {
      id: "tags",
      label: "It has tags",
      isDone: content.tags.length > 0,
      hint: "Tags connect it to related posts.",
    },
  ];
}
