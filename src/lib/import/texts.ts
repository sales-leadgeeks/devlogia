import { MAX_RENDER_MS, renderCost } from "@/lib/markdown/cost";
import { htmlToMarkdown, toMdx } from "@/lib/markdown/convert";

/**
 * Lets other requests through between two texts. Reading a file with a thousand articles takes many
 * seconds, and readers must not wait for that.
 */
export function createPause(maxBlockMs = 25) {
  let since = performance.now();
  return async () => {
    if (performance.now() - since > maxBlockMs) {
      await new Promise((resolve) => setImmediate(resolve));
      since = performance.now();
    }
  };
}

type ConvertedText = {
  readonly contentMdx: string;
  readonly notes: readonly string[];
  /** Readers would see the bare text, so somebody should look at it first. */
  readonly needsLook: boolean;
};

const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;
/** More elements that are never closed than any program writes. Sorting them out takes minutes. */
const isTangled = (html: string) => count(html, /<(?:a|b|i|u|s|em|strong|font|span|div|table|ul|ol|blockquote)\b/gi) - count(html, /<\/[a-z]/gi) > 200;
const withoutTags = (html: string) => html.replace(/<(?:"[^"]*"|'[^']*'|[^'">])*>/g, " ").replace(/[\\<{}*_[\]`]/g, "\\$&").trim();

const LOST_FORMAT = "Its elements are nested in a way that nobody can read, so only the text was kept. It becomes a draft.";
const TOO_COMPLICATED = "It is too long or too complicated, so readers would see the bare text. It becomes a draft: split it, or simplify it.";

function convert(source: string, format: "html" | "markdown") {
  if (format === "markdown") {
    return renderCost(source) > MAX_RENDER_MS ? { contentMdx: source.trim(), notes: [] } : toMdx(source);
  }
  return isTangled(source) ? null : { contentMdx: htmlToMarkdown(source), notes: [] };
}

/** One text of an old site. A single strange one never stops the others. */
export function convertText(source: string, format: "html" | "markdown"): ConvertedText {
  let converted: ReturnType<typeof convert> = null;
  try {
    converted = convert(source, format);
  } catch {
    // Elements inside each other, thousands of levels deep.
  }
  if (!converted) {
    return { contentMdx: withoutTags(source), notes: [LOST_FORMAT], needsLook: true };
  }
  const needsLook = renderCost(converted.contentMdx) > MAX_RENDER_MS;
  return { contentMdx: converted.contentMdx, notes: [...converted.notes, ...(needsLook ? [TOO_COMPLICATED] : [])], needsLook };
}
