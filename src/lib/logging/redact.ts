/**
 * Removes personal data and secrets from what goes to logs and to Sentry. Both are read by more
 * people, and kept longer, than the database.
 */
const HIDDEN = "[hidden]";
const MAX_DEPTH = 6;
const MAX_TEXT = 4_000;
const SECRET_NAME = /pass(word|phrase|wd)|secret|token$|authorization|cookie|api[-_]?key|signature|credential/i;

const PATTERNS: ReadonlyArray<readonly [pattern: RegExp, replacement: string]> = [
  // The password in mysql://user:password@host
  [/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/@:]*:[^\s/@]*@/gi, `$1${HIDDEN}@`],
  [/[^\s@"'`<>(),;:=/]+@[^\s@"'`<>(),;:/]+\.[a-z]{2,}/gi, "[email]"],
  [/\b(Bearer|Basic)\s+[\w.~+/=-]+/gi, `$1 ${HIDDEN}`],
  [/([?&#](?:[\w-]*token|code|key|secret|signature|sig|password|state)=)[^&\s"'<>]+/gi, `$1${HIDDEN}`],
  // Keys of this site and of the services it uses.
  [/\b(?:devlogia_sk|sk|rk|re|gsk|hf|whsec)_[\w-]{8,}|\bsk-[\w-]{16,}/g, HIDDEN],
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]*/g, HIDDEN],
];

export function redactText(text: string) {
  const short = text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}… (${text.length} characters)` : text;
  return PATTERNS.reduce((result, [pattern, replacement]) => result.replace(pattern, replacement), short);
}

/** Prisma quotes the whole query in its messages, with all values. Its last line has the reason. */
function messageOf({ name, message }: Error) {
  const text = name.startsWith("PrismaClient") ? (message.split("\n").findLast((line) => line.trim()) ?? "") : message;
  return redactText(text.trim());
}

/** Only the places, because a stack starts with the message. */
const placesOf = ({ stack }: Error) =>
  (stack ?? "")
    .split("\n")
    .filter((line) => /^\s+at /.test(line))
    .slice(0, 20)
    .join("\n");

function describeError(error: Error, depth: number) {
  const { code, status, digest, cause } = error as Error & { code?: unknown; status?: unknown; digest?: unknown };
  return {
    type: error.name,
    message: messageOf(error),
    ...(typeof code === "string" || typeof code === "number" ? { code } : {}),
    ...(typeof status === "number" ? { status } : {}),
    ...(typeof digest === "string" ? { digest } : {}),
    stack: placesOf(error),
    ...(cause === undefined ? {} : { cause: redact(cause, depth + 1) }),
  };
}

export function redact(value: unknown, depth = 0): unknown {
  if (typeof value === "string") {
    return redactText(value);
  }
  if (typeof value !== "object" || value === null || value instanceof Date) {
    return value;
  }
  if (depth >= MAX_DEPTH) {
    return "[…]";
  }
  if (value instanceof Error) {
    return describeError(value, depth);
  }
  if (Array.isArray(value)) {
    return value.map((entry) => redact(entry, depth + 1));
  }
  // Counting tokens is not a secret, so numbers stay.
  return Object.fromEntries(
    Object.entries(value).map(([name, entry]) => [
      name,
      SECRET_NAME.test(name) && typeof entry !== "number" && typeof entry !== "boolean" && entry != null ? HIDDEN : redact(entry, depth + 1),
    ]),
  );
}
