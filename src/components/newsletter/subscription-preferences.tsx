"use client";

import type { SubscriberStatus, SubscriptionFrequency } from "@prisma/client";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { FormError } from "@/components/account/AuthCard";
import { FrequencyField } from "@/components/newsletter/frequency-field";
import { Button } from "@/components/ui/button";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";

type SubscriptionPreferencesProps = {
  readonly token: string;
  readonly email: string;
  readonly status: SubscriberStatus;
  readonly frequency: SubscriptionFrequency;
};

export function SubscriptionPreferences({ token, email, status, frequency: saved }: SubscriptionPreferencesProps) {
  const [isSubscribed, setIsSubscribed] = useState(status === "ACTIVE");
  const [frequency, setFrequency] = useState(saved);
  const { isPending, error, run } = useAction();
  const url = `/api/unsubscribe/newsletter?${new URLSearchParams({ token })}`;

  if (!isSubscribed) {
    return (
      <div role="status" className="space-y-4">
        <p>
          <strong className="break-all">{email}</strong> gets no newsletter from us.
        </p>
        <Link href="/subscribe" className="font-medium text-primary underline underline-offset-4">
          Subscribe again
        </Link>
      </div>
    );
  }

  async function changeFrequency(next: SubscriptionFrequency) {
    const previous = frequency;
    setFrequency(next);
    if (await run(() => sendJson("PATCH", url, { frequency: next }))) {
      toast.success("Saved");
    } else {
      setFrequency(previous);
    }
  }

  return (
    <div className="space-y-6">
      <p>
        We write to <strong className="break-all">{email}</strong>.
      </p>
      <FrequencyField value={frequency} onChange={(next) => void changeFrequency(next)} isDisabled={isPending} />
      <Button
        type="button"
        variant="outline"
        disabled={isPending}
        onClick={async () => setIsSubscribed(!(await run(() => sendJson("POST", url))))}
      >
        Unsubscribe
      </Button>
      <FormError>{error}</FormError>
    </div>
  );
}
