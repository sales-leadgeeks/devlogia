export type DiffLine = {
  type: "add" | "delete" | "same";
  line: string;
  lineNumFrom?: number;
  lineNumTo?: number;
};

/** Above this many comparisons the changed middle is shown as one block instead of line by line. */
const MAX_CELLS = 4_000_000;

/** Lengths of the longest common subsequence of every pair of suffixes. */
function commonSuffixTable(from: readonly string[], to: readonly string[]) {
  const width = to.length + 1;
  const table = new Uint32Array((from.length + 1) * width);
  for (let i = from.length - 1; i >= 0; i -= 1) {
    for (let j = to.length - 1; j >= 0; j -= 1) {
      table[i * width + j] =
        from[i] === to[j]
          ? table[(i + 1) * width + j + 1] + 1
          : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    }
  }
  return (i: number, j: number) => table[i * width + j];
}

/** The smallest set of added and deleted lines that turns one text into the other. */
export function computeLineDiff(fromText: string, toText: string): DiffLine[] {
  const from = fromText.split("\n");
  const to = toText.split("\n");

  let start = 0;
  while (start < from.length && start < to.length && from[start] === to[start]) {
    start += 1;
  }
  let fromEnd = from.length;
  let toEnd = to.length;
  while (fromEnd > start && toEnd > start && from[fromEnd - 1] === to[toEnd - 1]) {
    fromEnd -= 1;
    toEnd -= 1;
  }

  const diffs: DiffLine[] = [];
  const same = (i: number, j: number) =>
    diffs.push({ type: "same", line: from[i], lineNumFrom: i + 1, lineNumTo: j + 1 });
  for (let i = 0; i < start; i += 1) {
    same(i, i);
  }

  const [fromMiddle, toMiddle] = [from.slice(start, fromEnd), to.slice(start, toEnd)];
  const isSmall = fromMiddle.length * toMiddle.length <= MAX_CELLS;
  const common = isSmall ? commonSuffixTable(fromMiddle, toMiddle) : null;
  let i = 0;
  let j = 0;
  while (i < fromMiddle.length || j < toMiddle.length) {
    const canDelete = i < fromMiddle.length;
    const canAdd = j < toMiddle.length;
    if (common && canDelete && canAdd && fromMiddle[i] === toMiddle[j]) {
      same(start + i, start + j);
      i += 1;
      j += 1;
    } else if (canDelete && (!canAdd || !common || common(i + 1, j) >= common(i, j + 1))) {
      diffs.push({ type: "delete", line: fromMiddle[i], lineNumFrom: start + i + 1 });
      i += 1;
    } else {
      diffs.push({ type: "add", line: toMiddle[j], lineNumTo: start + j + 1 });
      j += 1;
    }
  }

  for (let offset = 0; fromEnd + offset < from.length; offset += 1) {
    same(fromEnd + offset, toEnd + offset);
  }
  return diffs;
}

/** The diff between two revisions of the same document, as the revision APIs return it. */
export function diffRevisions<T extends { id: string; title: string; contentMdx: string; createdAt: Date }>(
  from: T,
  to: T,
) {
  const diffLines = computeLineDiff(from.contentMdx, to.contentMdx);
  const count = (type: (typeof diffLines)[number]["type"]) => diffLines.filter((line) => line.type === type).length;

  return {
    from: { id: from.id, title: from.title, createdAt: from.createdAt },
    to: { id: to.id, title: to.title, createdAt: to.createdAt },
    diffLines,
    stats: { adds: count("add"), deletes: count("delete"), same: count("same") },
  };
}
