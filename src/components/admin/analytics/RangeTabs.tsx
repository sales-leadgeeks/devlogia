import { FilterTabs } from "@/components/admin/list-controls";
import { RANGES, type Range } from "@/lib/statistics/report";

const LABELS: Record<Range, string> = { 7: "7 days", 30: "30 days", 90: "90 days", 365: "1 year" };

export function RangeTabs({ path, current }: { readonly path: string; readonly current: Range }) {
  return (
    <FilterTabs label="Period" tabs={RANGES.map((days) => ({ href: `${path}?days=${days}`, label: LABELS[days], isCurrent: days === current }))} />
  );
}
