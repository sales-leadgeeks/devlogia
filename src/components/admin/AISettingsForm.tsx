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

type AISettingsFormProps = { readonly initial: Settings<"ai">; readonly isConfigured: boolean };

export function AISettingsForm({ initial, isConfigured }: AISettingsFormProps) {
  const [settings, setSettings] = useState(initial);
  const { isPending, error, run } = useAction();

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await run(() => sendJson("PUT", "/api/admin/settings/ai", settings))) {
      toast.success("AI settings saved");
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {isConfigured ? null : (
        <p className="rounded-xl border border-border bg-muted/40 p-4 text-sm">
          No AI provider is configured, so nobody sees any AI tools. Set <code>AI_PROVIDER</code> and its key on the server to use them.
        </p>
      )}
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-4"
          checked={settings.isEnabled}
          onChange={(event) => setSettings((current) => ({ ...current, isEnabled: event.target.checked }))}
        />
        <span>
          <span className="font-medium">Offer AI tools to people who write</span>
          <span className="block text-xs text-muted-foreground">Nothing in a text changes until somebody accepts a suggestion.</span>
        </span>
      </label>
      <div className="space-y-2">
        <Label htmlFor="ai-monthly-tokens">Tokens per person and month</Label>
        <Input
          id="ai-monthly-tokens"
          type="number"
          min={0}
          max={1_000_000_000}
          placeholder="No limit"
          value={settings.monthlyTokens ?? ""}
          onChange={(event) => setSettings((current) => ({ ...current, monthlyTokens: event.target.value ? Number(event.target.value) : null }))}
        />
        <p className="text-xs text-muted-foreground">
          1,000 tokens are about 750 words, counting what is sent and what comes back. Leave it empty for no limit. Single people can have their own limit on the AI page.
        </p>
      </div>
      <FormError>{error}</FormError>
      <Button type="submit" disabled={isPending}>
        {isPending ? "Saving…" : "Save AI settings"}
      </Button>
    </form>
  );
}
