"use client";

import Link from "next/link";
import { useState } from "react";

import { FormError } from "@/components/account/AuthCard";
import { Button, buttonVariants } from "@/components/ui/button";
import { ResultMessage } from "@/components/ui/result-message";
import { fetchJson } from "@/lib/client/fetch-json";

/** A click, because mail scanners open every link and would use it up. */
export function ConfirmEmailButton({ token }: { readonly token: string }) {
  const [email, setEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  async function confirm() {
    setIsPending(true);
    setError(null);
    try {
      const result = await fetchJson<{ email: string }>("/api/account/email/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      setEmail(result.email);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong");
    }
    setIsPending(false);
  }

  if (email) {
    return (
      <ResultMessage className="space-y-5">
        <p className="text-sm">
          Done. Your account uses <span className="font-medium">{email}</span> now.
        </p>
        <Link href="/admin/account" className={buttonVariants()}>
          Go to your account
        </Link>
      </ResultMessage>
    );
  }
  return (
    <div className="space-y-5">
      <FormError>{error}</FormError>
      <Button type="button" className="h-12 w-full rounded-xl" isBusy={isPending} onClick={() => void confirm()}>
        {isPending ? "Confirming…" : "Confirm this address"}
      </Button>
    </div>
  );
}
