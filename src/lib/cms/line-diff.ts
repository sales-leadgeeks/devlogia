export type DiffLine = {
  type: "add" | "delete" | "same";
  line: string;
  lineNumFrom?: number;
  lineNumTo?: number;
};

export function computeLineDiff(fromText: string, toText: string): DiffLine[] {
  const fromLines = fromText.split("\n");
  const toLines = toText.split("\n");
  const diffs: DiffLine[] = [];

  let fromIdx = 0;
  let toIdx = 0;

  while (fromIdx < fromLines.length || toIdx < toLines.length) {
    const fromLine = fromLines[fromIdx];
    const toLine = toLines[toIdx];

    if (fromLine === toLine) {
      if (fromLine !== undefined) {
        diffs.push({ type: "same", line: fromLine, lineNumFrom: fromIdx + 1, lineNumTo: toIdx + 1 });
      }
      fromIdx++;
      toIdx++;
    } else if (toLine !== undefined && (!fromLines.slice(fromIdx).includes(toLine) || toLines.slice(toIdx).includes(fromLine))) {
      diffs.push({ type: "add", line: toLine, lineNumTo: toIdx + 1 });
      toIdx++;
    } else if (fromLine !== undefined) {
      diffs.push({ type: "delete", line: fromLine, lineNumFrom: fromIdx + 1 });
      fromIdx++;
    }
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
