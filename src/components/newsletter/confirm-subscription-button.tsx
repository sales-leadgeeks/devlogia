"use client";

import Link from "next/link";
import { useState } from "react";

import { FormError } from "@/components/account/AuthCard";
import { Button } from "@/components/ui/button";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";

/** A button and not just the page: mail scanners open every link, but they do not press buttons. */
export function ConfirmSubscriptionButton({ token }: { readonly token: string }) {
  const [isDone, setIsDone] = useState(false);
  const { isPending, error, run } = useAction();

  if (isDone) {
    return (
      <div role="status" className="space-y-4">
        <p>You are subscribed. The next article comes to your inbox.</p>
        <Link href="/blog" className="font-medium text-primary underline underline-offset-4">
          Read what is there already
        </Link>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <p>One click, and new articles come to your inbox.</p>
      <Button
        type="button"
        disabled={isPending}
        onClick={async () => setIsDone(Boolean(await run(() => sendJson("POST", "/api/subscribe/confirm", { token }))))}
      >
        Confirm subscription
      </Button>
      <FormError>{error}</FormError>
    </div>
  );
}
