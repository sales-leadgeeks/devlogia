/**
 * A first look at a comment. It cannot be perfect, so it only sorts: `spam` skips the queue but can
 * be found and approved there, `suspicious` always waits for a person, and `clean` follows the
 * setting of the site. The reasons are shown to moderators.
 */
export type SpamVerdict = { readonly verdict: "clean" | "suspicious" | "spam"; readonly reasons: readonly string[] };

type Submission = {
  readonly authorName: string;
  readonly authorEmail: string;
  readonly content: string;
  /** A field people cannot see. Only programs fill it in. */
  readonly website?: string;
  /** Milliseconds between showing the form and sending it, as far as the browser says. */
  readonly elapsedMs?: number;
  /** How often the same text was posted recently, anywhere on the site. */
  readonly duplicates: number;
};

const LINK = /https?:\/\/|www\.|\[url|<a\s/gi;
const PHRASES =
  /\b(viagra|cialis|casino|betting|jackpot|slot gacor|judi online|payday loans?|crypto (?:investment|recovery)|forex signals?|escort|essay writing service|buy (?:followers|backlinks)|seo (?:services|agency)|whatsapp (?:me|\+?\d)|telegram @|click here|earn \$?\d+)\b/gi;

const SPAM_SCORE = 5;
const SUSPICIOUS_SCORE = 2;

export function inspectComment(submission: Submission): SpamVerdict {
  const { content, authorName } = submission;
  const reasons: string[] = [];
  let score = 0;
  const add = (points: number, reason: string) => {
    score += points;
    reasons.push(reason);
  };

  if (submission.website?.trim()) {
    add(SPAM_SCORE, "filled in a hidden field");
  }
  if (submission.elapsedMs !== undefined && submission.elapsedMs < 2000) {
    add(3, "sent within two seconds");
  }
  if (submission.duplicates > 0) {
    add(submission.duplicates > 1 ? SPAM_SCORE : 3, "same text posted before");
  }

  const links = content.match(LINK)?.length ?? 0;
  if (links > 3) {
    add(SPAM_SCORE, `${links} links`);
  } else if (links > 0) {
    add(2, links === 1 ? "a link" : `${links} links`);
  }
  const phrases = new Set((`${authorName} ${content}`.match(PHRASES) ?? []).map((phrase) => phrase.toLowerCase()));
  if (phrases.size > 0) {
    add(3 * phrases.size, `typical spam words: ${[...phrases].slice(0, 3).join(", ")}`);
  }
  if (/https?:|www\.|\.(com|net|ru|xyz|top|shop)\b/i.test(authorName)) {
    add(3, "an address as the name");
  }

  const letters = content.replace(/[^\p{L}]/gu, "");
  if (letters.length > 20 && letters === letters.toUpperCase() && letters !== letters.toLowerCase()) {
    add(2, "only capital letters");
  }
  if (/(.)\1{9,}/u.test(content)) {
    add(2, "a character repeated many times");
  }

  const verdict = score >= SPAM_SCORE ? "spam" : score >= SUSPICIOUS_SCORE ? "suspicious" : "clean";
  return { verdict, reasons };
}
