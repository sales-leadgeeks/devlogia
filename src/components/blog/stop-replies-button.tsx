"use client";

import { Button } from "@/components/ui/button";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";
import { useState } from "react";

/** A click, because mail scanners open every link. */
export function StopRepliesButton({ token, email }: { readonly token: string; readonly email: string }) {
  const [isDone, setIsDone] = useState(false);
  const { isPending, error, run } = useAction();

  if (isDone) {
    return <p role="status">Done. We no longer write to {email} about replies.</p>;
  }
  return (
    <div className="space-y-4">
      <p>We write to {email} when somebody replies to a comment.</p>
      {error ? <p role="alert">{error}</p> : null}
      <Button
        type="button"
        disabled={isPending}
        onClick={async () => setIsDone((await run(() => sendJson("POST", "/api/unsubscribe/replies", { token }))) !== null)}
      >
        Stop these emails
      </Button>
    </div>
  );
}
