"use client";

import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { FormError } from "@/components/account/AuthCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";
import type { Settings } from "@/lib/settings";

type Retention = Settings<"retention">;

const FIELDS: ReadonlyArray<{ readonly name: keyof Retention; readonly label: string; readonly hint: string; readonly min: number }> = [
  { name: "visitDays", label: "Single visits", hint: "The numbers per day stay. How far people read can only be shown for this time.", min: 2 },
  { name: "messageDays", label: "Sent emails and webhooks", hint: "Also unused links, and newsletter addresses that were not confirmed or have ended.", min: 7 },
  { name: "aiDays", label: "Texts sent to AI", hint: "The first 200 characters, kept to look into problems. Usage in tokens stays.", min: 1 },
  { name: "auditDays", label: "Audit log", hint: "Who did what in the console. Leave it empty to keep it.", min: 30 },
];

export function RetentionSettingsForm({ initial }: { readonly initial: Retention }) {
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(FIELDS.map(({ name }) => [name, String(initial[name] ?? "")])));
  const { isPending, error, run } = useAction();

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const settings = Object.fromEntries(FIELDS.map(({ name }) => [name, values[name] ? Number(values[name]) : null]));
    if (await run(() => sendJson("PUT", "/api/admin/settings/retention", settings))) {
      toast.success("Saved. The daily cleanup uses these times.");
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {FIELDS.map(({ name, label, hint, min }) => (
        <div key={name} className="space-y-2">
          <Label htmlFor={name}>{label}</Label>
          <div className="flex items-center gap-3">
            <Input
              id={name}
              type="number"
              className="w-32"
              min={min}
              max={3650}
              required={name !== "auditDays"}
              placeholder={name === "auditDays" ? "Keep" : undefined}
              aria-describedby={`${name}-hint`}
              value={values[name]}
              onChange={(event) => setValues((current) => ({ ...current, [name]: event.target.value }))}
            />
            <span className="text-sm">days</span>
          </div>
          <p id={`${name}-hint`} className="text-xs text-muted-foreground">
            {hint}
          </p>
        </div>
      ))}
      <FormError>{error}</FormError>
      <Button type="submit" disabled={isPending}>
        {isPending ? "Saving…" : "Save times"}
      </Button>
    </form>
  );
}
