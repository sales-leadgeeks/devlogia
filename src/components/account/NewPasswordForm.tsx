"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { FormError } from "@/components/account/AuthCard";
import { PasswordField } from "@/components/account/PasswordField";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { passwordProblem } from "@/lib/account/password-policy";
import { fetchJson } from "@/lib/client/fetch-json";

type NewPasswordFormProps = {
  readonly purpose: "reset" | "invite";
  readonly token: string;
  readonly email: string;
};

const COPY = {
  reset: { url: "/api/account/password-reset/confirm", submit: "Save password", next: "/admin/login?notice=password" },
  invite: { url: "/api/account/invites/accept", submit: "Create account", next: "/admin/login?notice=welcome" },
};

/** Sets a password with a link from an email, for an existing account or a new one. */
export function NewPasswordForm({ purpose, token, email }: NewPasswordFormProps) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const { url, submit, next } = COPY[purpose];

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const problem = passwordProblem(password, email);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    setIsPending(true);
    try {
      await fetchJson(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password, ...(purpose === "invite" ? { name } : {}) }),
      });
      router.replace(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong");
      setIsPending(false);
    }
  }

  return (
    <form className="space-y-5" method="post" onSubmit={handleSubmit}>
      {/* Lets password managers store the new password for the right account. */}
      <input type="hidden" name="username" autoComplete="username" value={email} readOnly />
      {purpose === "invite" ? (
        <div className="space-y-2">
          <Label htmlFor="name">Your name</Label>
          <Input
            id="name"
            name="name"
            autoComplete="name"
            maxLength={120}
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="h-12 rounded-xl"
          />
        </div>
      ) : null}
      <PasswordField label="New password" isNew email={email} value={password} onChange={setPassword} className="h-12 rounded-xl" />
      <FormError>{error}</FormError>
      <Button type="submit" className="h-12 w-full rounded-xl" disabled={isPending}>
        {isPending ? "Saving…" : submit}
      </Button>
    </form>
  );
}
