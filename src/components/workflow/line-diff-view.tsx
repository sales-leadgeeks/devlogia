"use client";

import { useMemo } from "react";

import { computeLineDiff, type DiffLine } from "@/lib/cms/line-diff";
import { cn } from "@/lib/utils";

const CONTEXT = 3;

type Row = DiffLine | { readonly type: "skipped"; readonly count: number };

/** Folds long unchanged stretches, so a small change in a long text is easy to find. */
function foldUnchanged(lines: readonly DiffLine[]): Row[] {
  const isNearChange = lines.map((_, index) =>
    lines.slice(Math.max(0, index - CONTEXT), index + CONTEXT + 1).some((line) => line.type !== "same"),
  );
  const rows: Row[] = [];
  let skipped = 0;
  lines.forEach((line, index) => {
    if (!isNearChange[index]) {
      skipped += 1;
      return;
    }
    if (skipped > 0) {
      rows.push({ type: "skipped", count: skipped });
      skipped = 0;
    }
    rows.push(line);
  });
  if (skipped > 0) {
    rows.push({ type: "skipped", count: skipped });
  }
  return rows;
}

const ROW_STYLES = {
  add: "bg-emerald-500/15 text-emerald-950 dark:text-emerald-100",
  delete: "bg-red-500/15 text-red-950 dark:text-red-100",
  same: "text-muted-foreground",
} as const;
const MARKS = { add: "+", delete: "−", same: " " } as const;
const SPOKEN = { add: "Added: ", delete: "Removed: ", same: "" } as const;

type LineDiffViewProps = { readonly from: string; readonly to: string; readonly className?: string };

/** The lines that change from one text to the other. */
export function LineDiffView({ from, to, className }: LineDiffViewProps) {
  const rows = useMemo(() => foldUnchanged(computeLineDiff(from, to)), [from, to]);

  if (from === to) {
    return <p className="text-sm text-muted-foreground">The text is the same.</p>;
  }
  return (
    <ol
      tabIndex={0}
      aria-label="Changed lines"
      className={cn("overflow-auto rounded-lg border border-border bg-muted/30 font-mono text-xs leading-5", className)}
    >
      {rows.map((row, index) =>
        row.type === "skipped" ? (
          <li key={index} className="border-y border-border/60 bg-muted/60 px-3 py-0.5 text-muted-foreground">
            {row.count} unchanged {row.count === 1 ? "line" : "lines"}
          </li>
        ) : (
          <li key={index} className={cn("flex gap-2 px-3 py-0.5", ROW_STYLES[row.type])}>
            <span aria-hidden="true" className="w-3 shrink-0 select-none text-center font-bold">
              {MARKS[row.type]}
            </span>
            <span className="sr-only">{SPOKEN[row.type]}</span>
            <span className="min-w-0 whitespace-pre-wrap break-words">{row.line || " "}</span>
          </li>
        ),
      )}
    </ol>
  );
}
