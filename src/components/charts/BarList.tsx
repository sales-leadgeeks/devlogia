import Link from "next/link";

type BarRow = {
  readonly key: string;
  readonly label: string;
  readonly href?: string;
  /** The length of the bar. */
  readonly value: number;
  /** What is written at the end, such as "1,204" or "45%". */
  readonly text: string;
  readonly detail?: string;
};

type BarListProps = {
  readonly rows: readonly BarRow[];
  /** The value of a full bar. By default the largest one. */
  readonly max?: number;
  readonly emptyText: string;
};

/** Values to compare with each other, one bar per line. The numbers are always written out. */
export function BarList({ rows, max = Math.max(...rows.map(({ value }) => value), 0), emptyText }: BarListProps) {
  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">{emptyText}</p>;
  }
  return (
    <ul className="space-y-3">
      {rows.map(({ key, label, href, value, text, detail }) => (
        <li key={key} className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-4 text-sm">
            <span className="min-w-0 truncate" title={label}>
              {href ? (
                <Link href={href} className="font-medium underline-offset-4 hover:underline">
                  {label}
                </Link>
              ) : (
                label
              )}
            </span>
            <span className="shrink-0 font-medium tabular-nums">{text}</span>
          </div>
          <div aria-hidden="true" className="h-2 rounded-r bg-chart-1/10">
            <div className="h-full rounded-r bg-chart-1" style={{ width: `${max > 0 ? Math.max(0.5, (value / max) * 100) : 0}%` }} />
          </div>
          {detail ? <p className="text-xs text-muted-foreground">{detail}</p> : null}
        </li>
      ))}
    </ul>
  );
}
