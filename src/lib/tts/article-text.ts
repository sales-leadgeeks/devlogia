const BLOCKS = "h2, h3, h4, h5, h6, p, li, blockquote, figcaption, td, th";
/** Code read aloud helps nobody. */
const SILENT = "pre, code[data-language], script, style, svg, [aria-hidden='true'], iframe";
const MAX_LENGTH = 200;

export type SpeechPart = {
  readonly text: string;
  /** Where it starts within the whole text, from 0 to 1. */
  readonly start: number;
};

/** Cuts at the ends of sentences, and long sentences between words. */
export function splitForSpeech(text: string): string[] {
  const parts: string[] = [];
  for (const sentence of text.match(/[^.!?…]+(?:[.!?…]+["'”’)]*|$)\s*/g) ?? []) {
    let current = "";
    for (const word of sentence.trim().split(/\s+/)) {
      if (current && current.length + word.length + 1 > MAX_LENGTH) {
        parts.push(current);
        current = word;
      } else {
        current = current ? `${current} ${word}` : word;
      }
    }
    if (current) {
      parts.push(current);
    }
  }
  return parts;
}

/** The text of an article as it is on the page, in the order somebody would read it. */
export function readSpeechParts(title: string, article: HTMLElement | null): SpeechPart[] {
  const texts = [title];
  for (const block of article?.querySelectorAll<HTMLElement>(BLOCKS) ?? []) {
    if (block.closest(SILENT)) {
      continue;
    }
    const copy = block.cloneNode(true) as HTMLElement;
    // Blocks inside this one have their own turn.
    copy.querySelectorAll(`${SILENT}, ${BLOCKS}`).forEach((element) => element.remove());
    const text = (copy.textContent ?? "").replace(/\s+/g, " ").trim();
    if (text) {
      texts.push(text);
    }
  }

  const parts = texts.flatMap(splitForSpeech);
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  let position = 0;
  return parts.map((text) => {
    const start = total > 0 ? position / total : 0;
    position += text.length;
    return { text, start };
  });
}
