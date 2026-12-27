"use client";

import { Button } from "@/components/ui/button";
import { ResultMessage } from "@/components/ui/result-message";
import { useTranslator } from "@/i18n/client";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";
import { useState } from "react";

/** A click, because mail scanners open every link. */
export function StopRepliesButton({ token, email }: { readonly token: string; readonly email: string }) {
  const t = useTranslator();
  const [isDone, setIsDone] = useState(false);
  const { isPending, error, run } = useAction();

  if (isDone) {
    return <ResultMessage>{t("replies.done", { email })}</ResultMessage>;
  }
  return (
    <div className="space-y-4">
      <p>{t("replies.intro", { email })}</p>
      {error ? <p role="alert">{error}</p> : null}
      <Button
        type="button"
        isBusy={isPending}
        onClick={async () => setIsDone((await run(() => sendJson("POST", "/api/unsubscribe/replies", { token }))) !== null)}
      >
        {t("replies.stop")}
      </Button>
    </div>
  );
}
