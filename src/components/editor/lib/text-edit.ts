/** A text field at one moment: its value and the selection in it. */
export type TextState = { readonly value: string; readonly start: number; readonly end: number };

/** Replace `from` to `to` with `text`, then select `start` to `end` of the new value. */
export type TextChange = {
  readonly from: number;
  readonly to: number;
  readonly text: string;
  readonly start: number;
  readonly end: number;
};

export function applyChange(state: TextState, change: TextChange): TextState {
  return {
    value: state.value.slice(0, change.from) + change.text + state.value.slice(change.to),
    start: change.start,
    end: change.end,
  };
}

/** Puts the text in place of the selection and the cursor behind it. */
export function insertText({ start, end }: TextState, text: string): TextChange {
  return { from: start, to: end, text, start: start + text.length, end: start + text.length };
}

/**
 * Replaces a text that was read earlier, wherever it is now. Null when it was changed since, or when
 * it is there more than once and nobody can tell which one was meant.
 */
export function replaceKnown({ value }: TextState, known: { readonly text: string; readonly start?: number }, replacement: string): TextChange | null {
  const { text, start } = known;
  const isInPlace = start !== undefined && value.startsWith(text, start);
  const from = isInPlace ? start : value.indexOf(text);
  if (!text || from === -1 || (!isInPlace && value.indexOf(text, from + 1) !== -1)) {
    return null;
  }
  return { from, to: from + text.length, text: replacement, start: from, end: from + replacement.length };
}

/** Puts a block, such as an image or a table, on lines of its own. */
export function insertBlock(state: TextState, block: string): TextChange {
  const before = state.value.slice(0, state.start);
  const after = state.value.slice(state.end);
  const lead = before === "" || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const trail = after === "" ? "\n" : after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
  return insertText(state, `${lead}${block}${trail}`);
}

/** Wraps the selection in markers, or removes them when they are already there. */
export function toggleWrap({ value, start, end }: TextState, marker: string, placeholder: string): TextChange {
  const size = marker.length;
  const isWrapped = value.slice(start - size, start) === marker && value.slice(end, end + size) === marker;
  // "**" also starts and ends with "*": bold text is not italic.
  const isLongerMarker = value[start - size - 1] === marker[0] && value[end + size] === marker[0];
  if (isWrapped && !isLongerMarker) {
    const text = value.slice(start, end);
    return { from: start - size, to: end + size, text, start: start - size, end: end - size };
  }
  const text = value.slice(start, end) || placeholder;
  return { from: start, to: end, text: `${marker}${text}${marker}`, start: start + size, end: start + size + text.length };
}

/** Adds a prefix to every selected line, or removes it when all of them have it. */
export function togglePrefix({ value, start, end }: TextState, prefix: string | ((index: number) => string)): TextChange {
  const from = value.lastIndexOf("\n", start - 1) + 1;
  const nextBreak = value.indexOf("\n", end);
  const to = nextBreak === -1 ? value.length : nextBreak;
  const lines = value.slice(from, to).split("\n");
  const prefixOf = (index: number) => (typeof prefix === "string" ? prefix : prefix(index));
  const isPrefixed = lines.every((line, index) => line.startsWith(prefixOf(index)));
  const text = lines
    .map((line, index) => (isPrefixed ? line.slice(prefixOf(index).length) : `${prefixOf(index)}${line}`))
    .join("\n");
  const isCursor = start === end;
  return { from, to, text, start: isCursor ? from + text.length : from, end: from + text.length };
}

/** Turns the selection into a link and selects the part that is still missing. */
export function insertLink({ value, start, end }: TextState): TextChange {
  const selected = value.slice(start, end);
  if (/^https?:\/\/\S+$/.test(selected)) {
    const label = "link text";
    return { from: start, to: end, text: `[${label}](${selected})`, start: start + 1, end: start + 1 + label.length };
  }
  const label = selected || "link text";
  const urlStart = start + label.length + 3;
  return { from: start, to: end, text: `[${label}](https://)`, start: urlStart, end: urlStart + "https://".length };
}

/** Markdown for an image. Characters that would end the description early are removed. */
export function imageMarkdown(url: string, alt: string) {
  const address = url.replace(/[()\s]/g, (char) => `%${char.charCodeAt(0).toString(16).padStart(2, "0")}`);
  return `![${alt.replace(/[[\]\n]/g, " ").trim()}](${address})`;
}

/** The command being typed: a slash at the start of a line and what follows it, up to the cursor. */
export function slashQuery({ value, start, end }: TextState): { readonly from: number; readonly query: string } | null {
  if (start !== end) {
    return null;
  }
  const from = value.lastIndexOf("\n", start - 1) + 1;
  const match = /^\/([\w ]{0,24})$/.exec(value.slice(from, start));
  return match ? { from, query: match[1].toLowerCase() } : null;
}
