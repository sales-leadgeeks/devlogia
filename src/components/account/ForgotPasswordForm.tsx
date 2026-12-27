"use client";

import { useState, type FormEvent } from "react";

import { FormError } from "@/components/account/AuthCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ResultMessage } from "@/components/ui/result-message";
import { fetchJson } from "@/lib/client/fetch-json";

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setIsPending(true);
    try {
      await fetchJson("/api/account/password-reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      setSentTo(email);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong");
    }
    setIsPending(false);
  }

  if (sentTo) {
    return (
      <ResultMessage className="space-y-3 text-sm">
        <p>
          If <span className="font-medium">{sentTo}</span> has an account, an email with a link is on its way. The link
          works for 30 minutes.
        </p>
        <p className="text-muted-foreground">Nothing there? Look in the spam folder, or ask an administrator.</p>
      </ResultMessage>
    );
  }
  return (
    <form className="space-y-5" method="post" onSubmit={handleSubmit}>
      <div className="space-y-2">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          name="email"
          type="email"
          required
          autoComplete="username"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          className="h-12 rounded-xl"
        />
      </div>
      <FormError>{error}</FormError>
      <Button type="submit" className="h-12 w-full rounded-xl" isBusy={isPending}>
        {isPending ? "Sending…" : "Send reset link"}
      </Button>
    </form>
  );
}
