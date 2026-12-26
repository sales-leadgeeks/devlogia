"use client";

import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { FormError } from "@/components/account/AuthCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";
import type { Settings } from "@/lib/settings";

type CommentSettings = Settings<"comments">;

export function CommentSettingsForm({ initial }: { readonly initial: CommentSettings }) {
  const [settings, setSettings] = useState(initial);
  const { isPending, error, run } = useAction();
  const change = (fields: Partial<CommentSettings>) => setSettings((current) => ({ ...current, ...fields }));

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await run(() => sendJson("PUT", "/api/admin/settings/comments", settings))) {
      toast.success("Comment settings saved");
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" className="mt-0.5 size-4" checked={settings.isOpen} onChange={(event) => change({ isOpen: event.target.checked })} />
        <span>
          <span className="font-medium">Take new comments</span>
          <span className="block text-xs text-muted-foreground">Existing comments stay visible when this is off.</span>
        </span>
      </label>
      <div className="space-y-2">
        <Label htmlFor="auto-approve">Show without a review</Label>
        <Select
          id="auto-approve"
          value={settings.autoApprove}
          onChange={(event) => change({ autoApprove: event.target.value as CommentSettings["autoApprove"] })}
        >
          <option value="never">Nothing. Somebody approves every comment</option>
          <option value="returning">Comments of people who had one approved before</option>
          <option value="always">Everything that does not look like spam</option>
        </Select>
        <p className="text-xs text-muted-foreground">Comments with links or other signs of spam always wait.</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="close-after">Close comments after days</Label>
        <Input
          id="close-after"
          type="number"
          min={1}
          max={3650}
          placeholder="Never"
          value={settings.closeAfterDays ?? ""}
          onChange={(event) => change({ closeAfterDays: event.target.value ? Number(event.target.value) : null })}
        />
      </div>
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-4"
          checked={settings.notifyAuthors}
          onChange={(event) => change({ notifyAuthors: event.target.checked })}
        />
        <span>
          <span className="font-medium">Email authors when a comment waits</span>
          <span className="block text-xs text-muted-foreground">At most one email per post and hour.</span>
        </span>
      </label>
      <FormError>{error}</FormError>
      <Button type="submit" disabled={isPending}>
        {isPending ? "Saving…" : "Save comment settings"}
      </Button>
    </form>
  );
}
