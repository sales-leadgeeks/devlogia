"use client";

import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";

type ConfirmedSelectProps<V extends string> = {
  /** What is chosen, such as "Role of ada@example.com". */
  readonly label: string;
  readonly value: V;
  readonly options: ReadonlyArray<{ readonly value: V; readonly label: string }>;
  readonly isBusy: boolean;
  readonly onConfirm: (value: V) => void;
};

/**
 * A choice with consequences. With the keyboard, every arrow key chooses the next option, so nothing
 * happens before the button is pressed.
 */
export function ConfirmedSelect<V extends string>({ label, value, options, isBusy, onConfirm }: ConfirmedSelectProps<V>) {
  const [{ base, choice }, setState] = useState({ base: value, choice: value });
  if (base !== value) {
    // It was changed, here or by somebody else.
    setState({ base: value, choice: value });
  }
  const select = useRef<HTMLSelectElement>(null);
  return (
    <div className="flex items-center gap-2">
      <Select ref={select} className="h-9 w-40" aria-label={label} value={choice} onChange={(event) => setState({ base, choice: event.target.value as V })}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </Select>
      {choice === value ? null : (
        <Button
          type="button"
          size="sm"
          isBusy={isBusy}
          onClick={() => {
            // The button goes away.
            select.current?.focus();
            onConfirm(choice);
          }}
        >
          Change<span className="sr-only"> {label}</span>
        </Button>
      )}
    </div>
  );
}
