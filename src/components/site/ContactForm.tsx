"use client";

import { useState, type FormEvent } from "react";

import { FormError } from "@/components/account/AuthCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ResultMessage } from "@/components/ui/result-message";
import { Textarea } from "@/components/ui/textarea";
import { useTranslator } from "@/i18n/client";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";

export function ContactForm() {
  const t = useTranslator();
  const [sentFrom, setSentFrom] = useState<string | null>(null);
  const { isPending, error, isEmailWrong, run } = useAction();

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    if (await run(() => sendJson("POST", "/api/contact", fields))) {
      setSentFrom(fields.email);
    }
  }

  if (sentFrom) {
    return (
      <ResultMessage className="break-words rounded-2xl border border-border p-6">
        <p>{t("contact.sent", { email: sentFrom })}</p>
      </ResultMessage>
    );
  }
  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-5">
      <div className="space-y-2">
        <Label htmlFor="contact-name">{t("contact.name")}</Label>
        <Input id="contact-name" name="name" required maxLength={80} autoComplete="name" />
      </div>
      <div className="space-y-2">
        <Label htmlFor="contact-email">{t("contact.email")}</Label>
        <Input
          id="contact-email"
          name="email"
          type="email"
          required
          maxLength={191}
          autoComplete="email"
          aria-invalid={isEmailWrong || undefined}
          aria-describedby="contact-email-hint"
        />
        <p id="contact-email-hint" className="text-xs text-muted-foreground">
          {t("contact.privacy")}
        </p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="contact-message">{t("contact.message")}</Label>
        <Textarea id="contact-message" name="message" required minLength={10} maxLength={5000} className="min-h-40" />
      </div>
      <div aria-hidden="true" className="absolute -left-[9999px]">
        <label htmlFor="contact-website">{t("trap.label")}</label>
        <input id="contact-website" name="website" tabIndex={-1} autoComplete="off" />
      </div>
      <FormError>{error}</FormError>
      <Button type="submit" isBusy={isPending}>
        {t(isPending ? "sending" : "contact.send")}
      </Button>
    </form>
  );
}
