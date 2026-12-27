"use client";

import { signOut } from "next-auth/react";
import { useState } from "react";

import { FormError } from "@/components/account/AuthCard";
import { PasswordField } from "@/components/account/PasswordField";
import { Section } from "@/components/account/Section";
import { Button, buttonVariants } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";

type DataSectionProps = { readonly hasMfa: boolean; readonly articleCount: number };

export function DataSection({ hasMfa, articleCount }: DataSectionProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const { isPending, error, run, clearError } = useAction();

  async function remove() {
    if (await run(() => sendJson("DELETE", "/api/account", { password, ...(hasMfa ? { code } : {}) }))) {
      await signOut({ callbackUrl: "/" });
    }
  }

  function close() {
    setIsOpen(false);
    setPassword("");
    setCode("");
    clearError();
  }

  return (
    <Section title="Your data" description="Take everything with you, or leave for good.">
      <div className="space-y-2">
        <a href="/api/account/export" download className={buttonVariants({ variant: "outline", size: "sm" })}>
          Download my data
        </a>
        <p className="text-xs text-muted-foreground">A JSON file with your profile, articles, comments, devices and everything you did here.</p>
      </div>
      <div className="space-y-2">
        <Button type="button" variant="outline" size="sm" onClick={() => setIsOpen(true)}>
          Delete my account
        </Button>
      </div>
      {isOpen ? (
        <ConfirmDialog
          title="Delete your account?"
          description="This cannot be undone. Download your data first if you want to keep it."
          confirmLabel={isPending ? "Deleting…" : "Delete my account"}
          isDestructive
          isBusy={isPending || !password || (hasMfa && !code)}
          onClose={close}
          onConfirm={() => void remove()}
        >
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              void remove();
            }}
          >
            <ul className="list-disc space-y-1 pl-5 text-sm">
              <li>Your name, address, profile, devices and saved articles are deleted, and your newsletter ends.</li>
              <li>
                {articleCount === 0
                  ? "You have not written any articles."
                  : `Your ${articleCount === 1 ? "article stays" : `${articleCount} articles stay`} on the site without your name, drafts included. Delete first what should not stay.`}
              </li>
              <li>Comments you wrote with your address stay without your name.</li>
            </ul>
            <PasswordField label="Password" name="current-password" value={password} onChange={setPassword} />
            {hasMfa ? (
              <div className="space-y-2">
                <Label htmlFor="delete-code">Code from your app, or a recovery code</Label>
                <Input id="delete-code" autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value)} />
              </div>
            ) : null}
            <FormError>{error}</FormError>
          </form>
        </ConfirmDialog>
      ) : null}
    </Section>
  );
}
