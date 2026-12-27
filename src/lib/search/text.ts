/** Text handling for the search: no database, so it is easy to test. */

/** Words MySQL never indexes. Asking for one of them would match nothing. */
const STOPWORDS = new Set(
  "a about an are as at be by com de en for from how i in is it la of on or that the this to was what when where who will with und www".split(" "),
);
/** InnoDB indexes words from this length. */
const MIN_INDEXED_LENGTH = 3;
const MAX_TERMS = 8;

export const normalizeText = (text: string) => text.normalize("NFKC").toLowerCase();

const words = (text: string) => normalizeText(text).match(/[\p{L}\p{N}]+/gu) ?? [];

/** Scripts without spaces between words. The full-text index treats a whole sentence as one word. */
const isUnspaced = (text: string) => /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}]/u.test(text);

/** The words of a query that can narrow it down. If only stopwords are left, they have to do. */
export function queryTerms(query: string) {
  const all = [...new Set(words(query))].slice(0, MAX_TERMS);
  const useful = all.filter((word) => !STOPWORDS.has(word));
  return useful.length > 0 ? useful : all;
}

export const isIndexed = (term: string) => term.length >= MIN_INDEXED_LENGTH && !STOPWORDS.has(term) && !isUnspaced(term);

/**
 * The query in the boolean language of MySQL. Terms contain only letters and digits, so nobody can
 * smuggle an operator in. Each term also finds longer words that start with it.
 */
export function booleanQuery(terms: readonly string[], mode: "all" | "any") {
  return terms.map((term) => `${mode === "all" ? "+" : ""}${term}*`).join(" ");
}

/** Markdown reduced to the words a reader sees. */
export function plainText(markdown: string) {
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
    .replace(/[*_~`|]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export type TextPart = { readonly text: string; readonly isMatch: boolean };

/** Splits a text into matching and other parts, for showing matches without building HTML. */
export function highlight(text: string, terms: readonly string[]): TextPart[] {
  const patterns = terms.filter(Boolean).map((term) => (isUnspaced(term) ? term : `(?<![\\p{L}\\p{N}])${term}[\\p{L}\\p{N}]*`));
  if (!text || patterns.length === 0) {
    return text ? [{ text, isMatch: false }] : [];
  }
  const parts: TextPart[] = [];
  let end = 0;
  for (const match of text.matchAll(new RegExp(patterns.join("|"), "giu"))) {
    if (match.index > end) {
      parts.push({ text: text.slice(end, match.index), isMatch: false });
    }
    parts.push({ text: match[0], isMatch: true });
    end = match.index + match[0].length;
  }
  if (end < text.length) {
    parts.push({ text: text.slice(end), isMatch: false });
  }
  return parts;
}

const SNIPPET_LENGTH = 180;

/** The passage around the first match, cut at word boundaries. */
export function snippet(markdown: string, terms: readonly string[]): TextPart[] {
  const text = plainText(markdown);
  const first = highlight(text, terms).reduce(
    (state, part) => (state.found || part.isMatch ? { ...state, found: true } : { ...state, at: state.at + part.text.length }),
    { at: 0, found: false },
  );
  const center = first.found ? first.at : 0;
  let start = Math.max(0, center - SNIPPET_LENGTH / 3);
  if (start > 0) {
    const space = text.indexOf(" ", start);
    start = space === -1 || space > center ? center : space + 1;
  }
  let end = Math.min(text.length, start + SNIPPET_LENGTH);
  if (end < text.length) {
    const space = text.lastIndexOf(" ", end);
    end = space > start ? space : end;
  }
  const passage = `${start > 0 ? "… " : ""}${text.slice(start, end)}${end < text.length ? " …" : ""}`;
  return highlight(passage, terms);
}

/** Edits between two words, counting two swapped neighbors as one. Stops counting above `limit`. */
export function editDistance(a: string, b: string, limit: number) {
  if (Math.abs(a.length - b.length) > limit) {
    return limit + 1;
  }
  let beforePrevious: number[] = [];
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    let best = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        value = Math.min(value, beforePrevious[j - 2] + 1);
      }
      current.push(value);
      best = Math.min(best, value);
    }
    if (best > limit) {
      return limit + 1;
    }
    beforePrevious = previous;
    previous = current;
  }
  return previous[b.length];
}

/** How many typing errors are plausible in a word of this length. */
const tolerance = (length: number) => (length < 4 ? 0 : length < 8 ? 1 : 2);

/** Words with the number of texts they appear in. */
export type Vocabulary = ReadonlyMap<string, number>;

export function buildVocabulary(texts: Iterable<string>): Vocabulary {
  const counts = new Map<string, number>();
  for (const text of texts) {
    for (const word of new Set(words(text))) {
      if (word.length >= 4) {
        counts.set(word, (counts.get(word) ?? 0) + 1);
      }
    }
  }
  return counts;
}

/** The query with unknown words replaced by the closest known ones, or null when nothing fits. */
export function correctTerms(terms: readonly string[], vocabulary: Vocabulary): string[] | null {
  let isChanged = false;
  const corrected = terms.map((term) => {
    const limit = tolerance(term.length);
    if (limit === 0 || vocabulary.has(term)) {
      return term;
    }
    let best: { word: string; distance: number; count: number } | null = null;
    for (const [word, count] of vocabulary) {
      const distance = editDistance(term, word, limit);
      const isBetter = !best || distance < best.distance || (distance === best.distance && count > best.count);
      if (distance <= limit && isBetter) {
        best = { word, distance, count };
      }
    }
    if (!best) {
      return term;
    }
    isChanged = true;
    return best.word;
  });
  return isChanged ? corrected : null;
}

/** 0 to 1: how much two short texts have in common, letter by letter. */
export function textSimilarity(a: string, b: string) {
  const trigrams = (text: string) => {
    const found = words(text);
    const padded = found.length > 0 ? `  ${found.join(" ")} ` : "";
    return new Set(Array.from({ length: Math.max(0, padded.length - 2) }, (_, index) => padded.slice(index, index + 3)));
  };
  const [first, second] = [trigrams(a), trigrams(b)];
  const shared = [...first].filter((gram) => second.has(gram)).length;
  return shared === 0 ? 0 : (2 * shared) / (first.size + second.size);
}
