"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { describeTimeZone, fromDateTimeLocalValue, toDateTimeLocalValue } from "@/lib/datetime-local";
import { useIsHydrated } from "@/lib/hooks/use-is-hydrated";
import { formatDate } from "@/lib/utils";

type ScheduleFieldProps = {
  readonly label: string;
  readonly hint?: string;
  readonly value: string | null;
  readonly onChange: (value: string | null) => void;
  /** Says which day readers see. It is the one in UTC, so that everybody sees the same. */
  readonly showsPublicDate?: boolean;
};

/**
 * The server renders in its own timezone, which is usually not the author's. Until hydration
 * finishes the field stays empty and disabled instead of flashing a wrong time.
 */
export function ScheduleField({ label, hint, value, onChange, showsPublicDate }: ScheduleFieldProps) {
  const isHydrated = useIsHydrated();

  return (
    <div className="space-y-2">
      <Label htmlFor="publishedAt">{label}</Label>
      <Input
        id="publishedAt"
        name="publishedAt"
        type="datetime-local"
        aria-describedby="publishedAt-hint"
        disabled={!isHydrated}
        value={isHydrated ? toDateTimeLocalValue(value) : ""}
        onChange={(event) => onChange(fromDateTimeLocalValue(event.target.value))}
      />
      <p id="publishedAt-hint" className="text-xs text-muted-foreground">
        {isHydrated ? (
          <>
            Times are in your timezone, <span data-testid="schedule-timezone">{describeTimeZone(value)}</span>.{" "}
          </>
        ) : null}
        {showsPublicDate && value ? <>Readers see {formatDate(value)}, the day in UTC. </> : null}
        {hint}
      </p>
    </div>
  );
}
