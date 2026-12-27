"use client";

import type { SubscriberStatus, SubscriptionFrequency } from "@prisma/client";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { FormError } from "@/components/account/AuthCard";
import { FrequencyField } from "@/components/newsletter/frequency-field";
import { Button } from "@/components/ui/button";
import { ResultMessage } from "@/components/ui/result-message";
import { useTranslator } from "@/i18n/client";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";

type SubscriptionPreferencesProps = {
  readonly token: string;
  readonly email: string;
  readonly status: SubscriberStatus;
  readonly frequency: SubscriptionFrequency;
};

export function SubscriptionPreferences({ token, email, status, frequency: saved }: SubscriptionPreferencesProps) {
  const t = useTranslator();
  const [isSubscribed, setIsSubscribed] = useState(status === "ACTIVE");
  const [frequency, setFrequency] = useState(saved);
  const { isPending, error, run } = useAction();
  const url = `/api/unsubscribe/newsletter?${new URLSearchParams({ token })}`;

  if (!isSubscribed) {
    const text = (
      <>
        <p className="break-words">{t("newsletter.none", { email })}</p>
        <Link href={t.href("/subscribe")} className="font-medium text-primary underline underline-offset-4">
          {t("newsletter.again")}
        </Link>
      </>
    );
    // Only somebody who pressed the button needs to hear it at once.
    return status === "ACTIVE" ? <ResultMessage className="space-y-4">{text}</ResultMessage> : <div className="space-y-4">{text}</div>;
  }

  async function changeFrequency(next: SubscriptionFrequency) {
    const previous = frequency;
    setFrequency(next);
    if (await run(() => sendJson("PATCH", url, { frequency: next }))) {
      toast.success(t("newsletter.savedToast"));
    } else {
      setFrequency(previous);
    }
  }

  return (
    <div className="space-y-6">
      <p className="break-words">{t("newsletter.writeTo", { email })}</p>
      <FrequencyField value={frequency} onChange={(next) => void changeFrequency(next)} />
      <Button
        type="button"
        variant="outline"
        isBusy={isPending}
        onClick={async () => setIsSubscribed(!(await run(() => sendJson("POST", url))))}
      >
        {t("newsletter.unsubscribe")}
      </Button>
      <FormError>{error}</FormError>
    </div>
  );
}
