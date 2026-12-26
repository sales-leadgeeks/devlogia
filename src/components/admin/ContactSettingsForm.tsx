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

type ContactSettingsFormProps = { readonly initial: Settings<"contact">; readonly isEmailEnabled: boolean };

export function ContactSettingsForm({ initial, isEmailEnabled }: ContactSettingsFormProps) {
  const [email, setEmail] = useState(initial.email);
  const { isPending, error, run } = useAction();

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await run(() => sendJson("PUT", "/api/admin/settings/contact", { email }))) {
      toast.success("Contact settings saved");
    }
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-5">
      <div className="space-y-2">
        <Label htmlFor="contact-address">Send messages to</Label>
        <Input
          id="contact-address"
          type="email"
          maxLength={191}
          value={email}
          aria-describedby="contact-address-hint"
          onChange={(event) => setEmail(event.target.value)}
        />
        <p id="contact-address-hint" className="text-xs text-muted-foreground">
          Readers do not see this address. Leave it empty to close the contact form.
          {isEmailEnabled ? "" : " The form stays closed until this site can send email (EMAIL_PROVIDER)."}
        </p>
      </div>
      <FormError>{error}</FormError>
      <Button type="submit" disabled={isPending}>
        Save contact settings
      </Button>
    </form>
  );
}
