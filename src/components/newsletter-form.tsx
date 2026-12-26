"use client";

import type { SubscriptionFrequency } from "@prisma/client";
import { useState, type FormEvent } from "react";

import { FormError } from "@/components/account/AuthCard";
import { FrequencyField } from "@/components/newsletter/frequency-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";

export function NewsletterForm() {
  const [email, setEmail] = useState("");
  const [frequency, setFrequency] = useState<SubscriptionFrequency>("EVERY_POST");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const { isPending, error, run } = useAction();

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const website = new FormData(event.currentTarget).get("website");
    const body = { email, frequency, locale: document.documentElement.lang || "en", website: String(website ?? "") };
    if (await run(() => sendJson("POST", "/api/subscribe", body))) {
      setSentTo(email);
    }
  }

  if (sentTo) {
    return (
      <div role="status" className="space-y-3 text-sm leading-6">
        <p className="text-lg font-semibold">Check your inbox</p>
        <p>
          We sent a link to <strong className="break-all">{sentTo}</strong>. Open it to confirm that you want our emails. It can take
          a few minutes, and sometimes it ends up in the spam folder.
        </p>
        <Button type="button" variant="outline" size="sm" onClick={() => setSentTo(null)}>
          Use another address
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="space-y-2">
        <Label htmlFor="newsletter-email">Email address</Label>
        <Input
          id="newsletter-email"
          type="email"
          name="email"
          autoComplete="email"
          required
          maxLength={191}
          placeholder="you@example.com"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </div>
      <FrequencyField value={frequency} onChange={setFrequency} />
      <div aria-hidden="true" className="absolute -left-[9999px]">
        <label htmlFor="newsletter-website">Leave this empty</label>
        <input id="newsletter-website" name="website" tabIndex={-1} autoComplete="off" />
      </div>
      <Button type="submit" disabled={isPending} className="w-full">
        {isPending ? "Sending…" : "Subscribe"}
      </Button>
      <FormError>{error}</FormError>
    </form>
  );
}
