import type { SubscriptionFrequency } from "@prisma/client";

const OPTIONS: ReadonlyArray<{ value: SubscriptionFrequency; label: string; hint: string }> = [
  { value: "EVERY_POST", label: "Every article", hint: "As soon as it is published" },
  { value: "WEEKLY", label: "Once a week", hint: "Everything new in one email" },
];

type FrequencyFieldProps = {
  readonly value: SubscriptionFrequency;
  readonly onChange: (value: SubscriptionFrequency) => void;
  readonly isDisabled?: boolean;
};

export function FrequencyField({ value, onChange, isDisabled }: FrequencyFieldProps) {
  return (
    <fieldset disabled={isDisabled} className="space-y-2">
      <legend className="mb-2 text-sm font-medium">How often?</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {OPTIONS.map((option) => (
          <label
            key={option.value}
            className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 text-sm has-checked:border-primary has-checked:bg-primary/5"
          >
            <input
              type="radio"
              name="frequency"
              className="mt-1"
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
            />
            <span>
              <span className="block font-medium">{option.label}</span>
              <span className="block text-xs text-muted-foreground">{option.hint}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
