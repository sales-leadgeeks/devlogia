"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { FormError } from "@/components/account/AuthCard";
import { PasswordField } from "@/components/account/PasswordField";
import { Section } from "@/components/account/Section";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";

type ProfileSectionProps = {
  readonly name: string;
  readonly email: string;
  readonly isEmailVerified: boolean;
  readonly canSendEmail: boolean;
};

export function ProfileSection({ name: savedName, email, isEmailVerified, canSendEmail }: ProfileSectionProps) {
  const router = useRouter();
  const [name, setName] = useState(savedName);
  const [isEmailOpen, setIsEmailOpen] = useState(false);
  const { isPending, error, run } = useAction();

  async function saveName() {
    if (await run(() => sendJson("PATCH", "/api/account", { name }))) {
      toast.success("Name saved");
      router.refresh();
    }
  }

  return (
    <Section title="Profile" description="Your name appears to your team and with what you publish.">
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          void saveName();
        }}
      >
        <div className="space-y-2">
          <Label htmlFor="account-name">Name</Label>
          <div className="flex gap-2">
            <Input
              id="account-name"
              autoComplete="name"
              maxLength={120}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <Button type="submit" variant="outline" isBusy={isPending} disabled={name.trim() === savedName}>
              Save
            </Button>
          </div>
        </div>
        <FormError>{error}</FormError>
      </form>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 break-words text-sm">
          {email}{" "}
          <Badge variant={isEmailVerified ? "success" : "warning"}>{isEmailVerified ? "Confirmed" : "Not confirmed"}</Badge>
        </p>
        <Button type="button" size="sm" variant="outline" disabled={!canSendEmail} onClick={() => setIsEmailOpen(true)}>
          {isEmailVerified ? "Change email" : "Confirm or change"}
        </Button>
      </div>
      {canSendEmail ? null : (
        <p className="text-xs text-muted-foreground">This site cannot send email, so an address cannot be confirmed.</p>
      )}
      {isEmailOpen ? <EmailDialog currentEmail={email} onClose={() => setIsEmailOpen(false)} /> : null}
    </Section>
  );
}

function EmailDialog({ currentEmail, onClose }: { readonly currentEmail: string; readonly onClose: () => void }) {
  const [email, setEmail] = useState(currentEmail);
  const [password, setPassword] = useState("");
  const { isPending, error, run } = useAction();

  async function send() {
    if (await run(() => sendJson("POST", "/api/account/email", { email, password }))) {
      toast.success("Check your inbox", { description: `The link we sent to ${email} confirms the address.` });
      onClose();
    }
  }

  return (
    <Dialog
      size="sm"
      title="Email address"
      description="We send a link to the address. Your account uses it once you open the link."
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="email-form" isBusy={isPending}>
            Send link
          </Button>
        </>
      }
    >
      <form
        id="email-form"
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <div className="space-y-2">
          <Label htmlFor="new-email">Email</Label>
          <Input id="new-email" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
        </div>
        <PasswordField label="Your password" value={password} onChange={setPassword} />
        <FormError>{error}</FormError>
      </form>
    </Dialog>
  );
}
