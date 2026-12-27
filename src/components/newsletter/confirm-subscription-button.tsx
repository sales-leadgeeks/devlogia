"use client";

import Link from "next/link";
import { useState } from "react";

import { FormError } from "@/components/account/AuthCard";
import { Button } from "@/components/ui/button";
import { ResultMessage } from "@/components/ui/result-message";
import { useTranslator } from "@/i18n/client";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";

/** A button and not just the page: mail scanners open every link, but they do not press buttons. */
export function ConfirmSubscriptionButton({ token }: { readonly token: string }) {
  const t = useTranslator();
  const [isDone, setIsDone] = useState(false);
  const { isPending, error, run } = useAction();

  if (isDone) {
    return (
      <ResultMessage className="space-y-4">
        <p>{t("newsletter.confirmed")}</p>
        <Link href={t.href("/blog")} className="font-medium text-primary underline underline-offset-4">
          {t("newsletter.readNow")}
        </Link>
      </ResultMessage>
    );
  }
  return (
    <div className="space-y-4">
      <p>{t("newsletter.confirmIntro")}</p>
      <Button
        type="button"
        isBusy={isPending}
        onClick={async () => setIsDone(Boolean(await run(() => sendJson("POST", "/api/subscribe/confirm", { token }))))}
      >
        {t("newsletter.confirm")}
      </Button>
      <FormError>{error}</FormError>
    </div>
  );
}
