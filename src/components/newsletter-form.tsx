"use client";

import type { SubscriptionFrequency } from "@prisma/client";
import { useState, type FormEvent } from "react";

import { FormError } from "@/components/account/AuthCard";
import { FrequencyField } from "@/components/newsletter/frequency-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ResultMessage } from "@/components/ui/result-message";
import { useTranslator } from "@/i18n/client";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";

export function NewsletterForm() {
  const t = useTranslator();
  const [email, setEmail] = useState("");
  const [frequency, setFrequency] = useState<SubscriptionFrequency>("EVERY_POST");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const { isPending, error, isEmailWrong, run } = useAction();

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const website = new FormData(event.currentTarget).get("website");
    const body = { email, frequency, locale: t.locale, website: String(website ?? "") };
    if (await run(() => sendJson("POST", "/api/subscribe", body))) {
      setSentTo(email);
    }
  }

  if (sentTo) {
    return (
      <ResultMessage className="space-y-3 text-sm leading-6">
        <p className="text-lg font-semibold">{t("newsletter.checkInbox")}</p>
        <p className="break-words">{t("newsletter.sent", { email: sentTo })}</p>
        <Button type="button" variant="outline" size="sm" onClick={() => setSentTo(null)}>
          {t("newsletter.otherAddress")}
        </Button>
      </ResultMessage>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="space-y-2">
        <Label htmlFor="newsletter-email">{t("newsletter.email")}</Label>
        <Input
          id="newsletter-email"
          type="email"
          name="email"
          autoComplete="email"
          aria-invalid={isEmailWrong || undefined}
          required
          maxLength={191}
          placeholder="you@example.com"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </div>
      <FrequencyField value={frequency} onChange={setFrequency} />
      <div aria-hidden="true" className="absolute -left-[9999px]">
        <label htmlFor="newsletter-website">{t("trap.label")}</label>
        <input id="newsletter-website" name="website" tabIndex={-1} autoComplete="off" />
      </div>
      <Button type="submit" isBusy={isPending} className="w-full">
        {t(isPending ? "sending" : "newsletter.subscribe")}
      </Button>
      <FormError>{error}</FormError>
    </form>
  );
}
