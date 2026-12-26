import {
  insertBlock,
  insertLink,
  togglePrefix,
  toggleWrap,
  type TextChange,
  type TextState,
} from "@/components/editor/lib/text-edit";

export type EditorCommand = {
  readonly id: string;
  readonly label: string;
  /** Extra words that find the command in the slash menu. */
  readonly keywords: string;
  /** What the toolbar button shows. Commands without it are only in the slash menu. */
  readonly symbol?: string;
  /** Used with Ctrl, or Cmd on a Mac. */
  readonly shortcut?: string;
} & ({ readonly run: (state: TextState) => TextChange } | { readonly opens: "media" });

const CODE_BLOCK = "```ts\n\n```";
const TABLE = "| Column | Column |\n| ------ | ------ |\n| Cell   | Cell   |";

export const COMMANDS: readonly EditorCommand[] = [
  { id: "heading", label: "Heading", keywords: "h2 title section", symbol: "H2", run: (s) => togglePrefix(s, "## ") },
  { id: "subheading", label: "Subheading", keywords: "h3 title", symbol: "H3", run: (s) => togglePrefix(s, "### ") },
  { id: "bold", label: "Bold", keywords: "strong", symbol: "B", shortcut: "b", run: (s) => toggleWrap(s, "**", "bold text") },
  { id: "italic", label: "Italic", keywords: "emphasis", symbol: "I", shortcut: "i", run: (s) => toggleWrap(s, "*", "italic text") },
  { id: "code", label: "Inline code", keywords: "monospace", symbol: "</>", shortcut: "e", run: (s) => toggleWrap(s, "`", "code") },
  { id: "link", label: "Link", keywords: "url href", symbol: "Link", shortcut: "k", run: insertLink },
  { id: "bullets", label: "Bulleted list", keywords: "unordered ul", symbol: "• List", run: (s) => togglePrefix(s, "- ") },
  { id: "numbers", label: "Numbered list", keywords: "ordered ol steps", symbol: "1. List", run: (s) => togglePrefix(s, (i) => `${i + 1}. `) },
  { id: "quote", label: "Quote", keywords: "blockquote citation", symbol: "Quote", run: (s) => togglePrefix(s, "> ") },
  { id: "image", label: "Image", keywords: "picture photo media upload", symbol: "Image", opens: "media" },
  { id: "code-block", label: "Code block", keywords: "snippet pre fence", run: (s) => blockWithCursor(s, CODE_BLOCK, 6) },
  { id: "table", label: "Table", keywords: "grid columns rows", run: (s) => insertBlock(s, TABLE) },
  { id: "callout", label: "Callout", keywords: "note info warning box", run: (s) => blockWithCursor(s, "<Callout></Callout>", 9) },
  { id: "divider", label: "Divider", keywords: "horizontal rule line hr", run: (s) => insertBlock(s, "---") },
];

/** Inserts a block and leaves the cursor `offset` characters into it. */
function blockWithCursor(state: TextState, block: string, offset: number): TextChange {
  const change = insertBlock(state, block);
  const cursor = change.from + change.text.indexOf(block) + offset;
  return { ...change, start: cursor, end: cursor };
}

export function findCommands(query: string) {
  const typed = query.trim().split(/\s+/).filter(Boolean);
  return COMMANDS.filter(({ label, keywords }) => {
    const words = `${label} ${keywords}`.toLowerCase().split(" ");
    return typed.every((start) => words.some((word) => word.startsWith(start)));
  });
}
