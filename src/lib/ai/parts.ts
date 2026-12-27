/** The largest part of a text that is translated in one request. */
export const MAX_TRANSLATION_PART = 6_000;

/** Behind the last line, sentence or word, in this order, unless that would leave a very small part. */
function findCut(text: string) {
  for (const separator of ["\n", ". ", " "]) {
    const index = text.lastIndexOf(separator);
    if (index >= text.length / 2) {
      return index + separator.length;
    }
  }
  return text.length;
}

/**
 * Splits a Markdown text between paragraphs into parts of at most `max` characters, so that each can
 * be translated by itself. Joining the parts gives the text back. Code blocks are never cut; a
 * single paragraph that is too long is cut at a line or sentence.
 */
export function splitMarkdown(text: string, max: number): string[] {
  // Every block keeps the empty lines behind it. A fenced code block counts as one block.
  const blocks = text.match(/(?:(?:^|(?<=\n))(`{3,}|~{3,})[\s\S]*?\n\1[^\n]*(?:\n\s*|$))|[^\n]*\n(?:[^\S\n]*\n)*|[^\n]+$/g) ?? [];
  const parts: string[] = [];
  let part = "";
  const close = () => {
    if (part) {
      parts.push(part);
      part = "";
    }
  };
  for (const block of blocks) {
    if (part.length + block.length > max) {
      close();
    }
    if (block.length <= max) {
      part += block;
      continue;
    }
    for (let rest = block; rest; ) {
      const cut = rest.length <= max ? rest.length : findCut(rest.slice(0, max));
      parts.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
  }
  close();
  return parts;
}
