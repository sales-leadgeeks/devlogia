"use client";

import { useState } from "react";
import { toast } from "sonner";

import { FormError } from "@/components/account/AuthCard";
import { PasswordField } from "@/components/account/PasswordField";
import { Section } from "@/components/account/Section";
import { Button } from "@/components/ui/button";
import { passwordProblem } from "@/lib/account/password-policy";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";

export function PasswordSection({ email }: { readonly email: string }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [password, setPassword] = useState("");
  const { isPending, error, run } = useAction();

  async function save() {
    if (await run(() => sendJson("POST", "/api/account/password", { currentPassword, password }))) {
      setCurrentPassword("");
      setPassword("");
      toast.success("Password changed", { description: "Your other devices were signed out." });
    }
  }

  return (
    <Section title="Password" description="Changing it signs out your other devices.">
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <input type="hidden" name="username" autoComplete="username" value={email} readOnly />
        <PasswordField label="Current password" name="current-password" value={currentPassword} onChange={setCurrentPassword} />
        <PasswordField label="New password" name="new-password" isNew email={email} value={password} onChange={setPassword} />
        <FormError>{error}</FormError>
        <Button type="submit" variant="outline" isBusy={isPending} disabled={!currentPassword || !password || passwordProblem(password, email) !== null}>
          {isPending ? "Saving…" : "Change password"}
        </Button>
      </form>
    </Section>
  );
}
