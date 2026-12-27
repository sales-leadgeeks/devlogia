/**
 * How long a text takes to render, in milliseconds, measured on one core of a small server. Rendering
 * keeps the process busy, so other visitors wait. The time grows with the square of some signs in one
 * paragraph: 12 KB of "*a*a*a" take a second, 80 KB take forty.
 */
const PER_CHARACTER = 0.002;
const PER_LINE = 0.12;
const PER_SIGN = 0.04;
const PER_SIGN_PAIR = 3e-5;
const PER_BRACE_PAIR = 1e-4;
const PER_OPEN_COMMENT = 7e-5;
const PER_TAG = 0.08;
const PER_LEVEL_PAIR = 3e-3;
/** Quotes and lists inside each other. More would end in a stack overflow. */
const MAX_LEVELS = 60;

/** About 60,000 words. A long article takes a tenth of a second. */
export const MAX_RENDER_MS = 1_500;

/** "> > - text" is three levels deep. Lists inside lists are indented by two characters or more. */
function levels(line: string) {
  const markers = /^(?:[ \t]*(?:>|(?:[-*+]|\d{1,9}[.)])(?=[ \t]|$)))+/.exec(line)?.[0] ?? "";
  const indentation = /^[ \t]*/.exec(line)![0].replaceAll("\t", "    ").length;
  return count(markers, />|[-*+]|\d+/g) + indentation / 2;
}

const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;

function blockCost(lines: readonly string[]) {
  const text = lines.join("\n");
  // The cells of a table are read one by one, so only signs in the same line meet.
  const isTable = lines.length > 1 && /^[\s>]*\|?[\s:]*-[\s:|-]*$/.test(lines[1]) && lines[1].includes("|");
  const pairs = isTable ? lines.reduce((sum, line) => sum + count(line, /[*_~\]]/g) ** 2, 0) : count(text, /[*_~\]]/g) ** 2;
  return (
    text.length * PER_CHARACTER +
    lines.length * PER_LINE +
    count(text, /[*_~\]@`<|]|:\/\//g) * PER_SIGN +
    pairs * PER_SIGN_PAIR +
    count(text, /\{/g) ** 2 * PER_BRACE_PAIR +
    count(text, /<[a-z/]/gi) * PER_TAG +
    lines.reduce((sum, line) => sum + levels(line) ** 2, 0) * PER_LEVEL_PAIR +
    count(text, /<[!?]/g) * text.length * PER_OPEN_COMMENT
  );
}

export function renderCost(source: string) {
  let cost = 0;
  let block: string[] = [];
  let fence: string | null = null;
  const endBlock = () => {
    cost += block.length > 0 ? blockCost(block) : 0;
    block = [];
  };
  for (const line of source.split("\n")) {
    const mark = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence !== null) {
      cost += line.length * PER_CHARACTER;
      if (mark && mark[1].startsWith(fence) && !mark[2].trim()) {
        fence = null;
      }
    } else if (mark && !(mark[1][0] === "`" && mark[2].includes("`"))) {
      endBlock();
      fence = mark[1];
    } else if (levels(line) > MAX_LEVELS) {
      return Infinity;
    } else if (/^[\s>]*$/.test(line)) {
      endBlock();
    } else {
      block.push(line);
    }
  }
  endBlock();
  return cost;
}
