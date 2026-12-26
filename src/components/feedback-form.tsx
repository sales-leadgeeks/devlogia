"use client";

import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useTranslator } from "@/i18n/client";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";

/** A note to the author that is not published. */
export function FeedbackForm({ slug }: { readonly slug: string }) {
  const t = useTranslator();
  const [message, setMessage] = useState("");
  const [isSent, setIsSent] = useState(false);
  const { isPending, error, run } = useAction();

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSent(false);
    const payload = { slug, message: message.trim() };
    if (await run(() => sendJson("POST", "/api/telemetry", { event: "feedback", payload }))) {
      setMessage("");
      setIsSent(true);
    }
  }

  return (
    <form
      onSubmit={(event) => void handleSubmit(event)}
      aria-labelledby="feedback"
      className="not-prose mt-12 grid gap-6 rounded-2xl border border-border/70 bg-card/70 p-6 shadow-sm sm:p-8 lg:grid-cols-[0.75fr_1.25fr]"
    >
      <div>
        <h2 id="feedback" className="text-xl font-semibold tracking-[-0.025em]">
          {t("feedback.title")}
        </h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">{t("feedback.intro")}</p>
      </div>
      <div className="space-y-3">
        <Label htmlFor="feedback-message">{t("feedback.label")}</Label>
        <Textarea
          id="feedback-message"
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          placeholder={t("feedback.placeholder")}
          minLength={10}
          maxLength={500}
          required
          className="min-h-28 rounded-xl bg-background/80"
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={isPending} className="rounded-full px-5">
            {t(isPending ? "sending" : "feedback.send")}
          </Button>
          <p role="status" className="text-sm">
            {isSent ? t("feedback.thanks") : null}
          </p>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </div>
      </div>
    </form>
  );
}
