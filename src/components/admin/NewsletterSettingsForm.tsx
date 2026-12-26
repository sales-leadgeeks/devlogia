"use client";

import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { FormError } from "@/components/account/AuthCard";
import { Button } from "@/components/ui/button";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";
import type { Settings } from "@/lib/settings";

export function NewsletterSettingsForm({ initial }: { readonly initial: Settings<"newsletter"> }) {
  const [settings, setSettings] = useState(initial);
  const { isPending, error, run } = useAction();

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await run(() => sendJson("PUT", "/api/admin/settings/newsletter", settings))) {
      toast.success("Newsletter settings saved");
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-4"
          checked={settings.announcePosts}
          onChange={(event) => setSettings({ announcePosts: event.target.checked })}
        />
        <span>
          <span className="font-medium">Send every new post to the subscribers</span>
          <span className="block text-xs text-muted-foreground">
            A few minutes after it goes live, so there is time to stop it on the newsletter page. Weekly digests are sent either way.
          </span>
        </span>
      </label>
      <FormError>{error}</FormError>
      <Button type="submit" disabled={isPending}>
        Save newsletter settings
      </Button>
    </form>
  );
}
