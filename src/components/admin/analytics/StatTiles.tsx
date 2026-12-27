import type { Totals } from "@/lib/statistics/report";

const number = new Intl.NumberFormat("en");
const percent = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 0 });

/** "2 min 05 s" */
export function formatSeconds(seconds: number) {
  const rounded = Math.round(seconds);
  return rounded < 60 ? `${rounded} s` : `${Math.floor(rounded / 60)} min ${String(rounded % 60).padStart(2, "0")} s`;
}

type Tile = { readonly label: string; readonly value: string; readonly hint: string; readonly change?: number | null };

function Change({ value }: { readonly value: number }) {
  if (Math.abs(value) < 0.005) {
    return <span className="text-xs text-muted-foreground">as before</span>;
  }
  const isUp = value > 0;
  return (
    <span className={isUp ? "text-xs font-medium text-emerald-800 dark:text-emerald-300" : "text-xs font-medium text-red-800 dark:text-red-300"}>
      <span aria-hidden="true">{isUp ? "↑" : "↓"}</span> {percent.format(Math.abs(value))} {isUp ? "more" : "less"}
    </span>
  );
}

const change = (now: number | null, before: number | null) => (now !== null && before ? now / before - 1 : null);

/** The headline numbers, and how they compare with the same number of days before. */
export function StatTiles({ totals, previous }: { readonly totals: Totals; readonly previous?: Totals }) {
  const tiles: readonly Tile[] = [
    { label: "Page views", value: number.format(totals.views), hint: "Every page that was opened", change: change(totals.views, previous?.views ?? null) },
    {
      label: "Visitors",
      value: number.format(totals.visitors),
      hint: "Different people per day, added up",
      change: change(totals.visitors, previous?.visitors ?? null),
    },
    {
      label: "Read to the end",
      value: totals.finishedRate === null ? "–" : percent.format(totals.finishedRate),
      hint: "Of all visits to articles",
      change: change(totals.finishedRate, previous?.finishedRate ?? null),
    },
    {
      label: "Time on an article",
      value: totals.averageSeconds === null ? "–" : formatSeconds(totals.averageSeconds),
      hint: "On average, while the page was visible",
      change: change(totals.averageSeconds, previous?.averageSeconds ?? null),
    },
  ];
  return (
    <dl className="grid gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2 xl:grid-cols-4">
      {tiles.map(({ label, value, hint, change: difference }) => (
        <div key={label} className="space-y-1 bg-card p-5">
          <dt className="text-sm text-muted-foreground">{label}</dt>
          <dd className="space-y-1">
            <span className="flex flex-wrap items-baseline gap-x-3">
              <span className="text-2xl font-semibold tracking-tight">{value}</span>
              {difference === null || difference === undefined ? null : <Change value={difference} />}
            </span>
            <span className="block text-xs text-muted-foreground">{hint}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}
