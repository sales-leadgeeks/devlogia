"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { renderSVG } from "uqr";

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

type MfaSectionProps = { readonly isEnabled: boolean; readonly recoveryCodesLeft: number };
type OpenDialog = "enable" | "disable" | "codes";
type Setup = { readonly secret: string; readonly uri: string };

export function MfaSection({ isEnabled, recoveryCodesLeft }: MfaSectionProps) {
  const router = useRouter();
  const [dialog, setDialog] = useState<OpenDialog | null>(null);

  function close() {
    setDialog(null);
    router.refresh();
  }

  return (
    <Section
      title="Two-factor authentication"
      description="Signing in then also needs a code from an app on your phone, so a stolen password is not enough."
    >
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <Badge variant={isEnabled ? "success" : "default"}>{isEnabled ? "On" : "Off"}</Badge>
        {isEnabled ? `${recoveryCodesLeft} of 10 recovery codes left` : null}
      </p>
      {isEnabled && recoveryCodesLeft <= 3 ? (
        <p className="text-sm text-amber-900 dark:text-amber-200">
          You are running out of recovery codes. Create new ones before you need them.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {isEnabled ? (
          <>
            <Button type="button" variant="outline" size="sm" onClick={() => setDialog("codes")}>
              New recovery codes
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setDialog("disable")}>
              Turn off
            </Button>
          </>
        ) : (
          <Button type="button" variant="outline" size="sm" onClick={() => setDialog("enable")}>
            Set up
          </Button>
        )}
      </div>
      {dialog === "enable" ? <EnableDialog onClose={close} /> : null}
      {dialog === "disable" || dialog === "codes" ? <ConfirmDialog purpose={dialog} onClose={close} /> : null}
    </Section>
  );
}

type CodeInputProps = {
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** The second step of a dialog: takes the focus of the first one, and names what helps to fill it in. */
  readonly describedBy?: string;
};

const takeFocus = (input: HTMLInputElement | null) => input?.focus();

function CodeInput({ value, onChange, describedBy }: CodeInputProps) {
  return (
    <div className="space-y-2">
      <Label htmlFor="mfa-code">Code from the app</Label>
      <Input
        id="mfa-code"
        ref={describedBy ? takeFocus : undefined}
        aria-describedby={describedBy}
        required
        autoComplete="one-time-code"
        autoCapitalize="none"
        spellCheck={false}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="font-mono tracking-widest"
      />
    </div>
  );
}

function EnableDialog({ onClose }: { readonly onClose: () => void }) {
  const [password, setPassword] = useState("");
  const [setup, setSetup] = useState<Setup | null>(null);
  const [code, setCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<readonly string[] | null>(null);
  const { isPending, error, run } = useAction();

  async function next() {
    if (!setup) {
      setSetup(await run(() => sendJson<Setup>("POST", "/api/account/mfa", { password })));
      return;
    }
    const result = await run(() => sendJson<{ recoveryCodes: string[] }>("PUT", "/api/account/mfa", { code }));
    if (result) {
      setRecoveryCodes(result.recoveryCodes);
    }
  }

  if (recoveryCodes) {
    return <RecoveryCodesDialog codes={recoveryCodes} onClose={onClose} />;
  }
  return (
    <Dialog
      size="sm"
      title="Set up two-factor authentication"
      description={setup ? "Scan the picture with an authenticator app, then enter the code it shows." : "Confirm that it is you."}
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="mfa-form" isBusy={isPending}>
            {setup ? "Turn on" : "Continue"}
          </Button>
        </>
      }
    >
      <form
        id="mfa-form"
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void next();
        }}
      >
        {setup ? (
          <>
            <div
              role="img"
              aria-label="QR code for your authenticator app"
              className="mx-auto w-48 overflow-hidden rounded-lg bg-white p-2"
              dangerouslySetInnerHTML={{ __html: renderSVG(setup.uri, { border: 1 }) }}
            />
            <p id="mfa-key" className="text-xs text-muted-foreground">
              Cannot scan it? Enter this key by hand:{" "}
              <code data-testid="mfa-secret" className="break-all font-mono text-foreground">
                {setup.secret.replace(/(.{4})(?=.)/g, "$1 ")}
              </code>
            </p>
            <CodeInput value={code} onChange={setCode} describedBy="mfa-key" />
          </>
        ) : (
          <PasswordField label="Your password" value={password} onChange={setPassword} />
        )}
        <FormError>{error}</FormError>
      </form>
    </Dialog>
  );
}

const CONFIRM_COPY = {
  disable: {
    title: "Turn off two-factor authentication",
    description: "Your password alone will be enough to sign in.",
    submit: "Turn off",
  },
  codes: {
    title: "Create new recovery codes",
    description: "The codes you have now stop working.",
    submit: "Create codes",
  },
};

function ConfirmDialog({ purpose, onClose }: { readonly purpose: "disable" | "codes"; readonly onClose: () => void }) {
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<readonly string[] | null>(null);
  const { isPending, error, run } = useAction();
  const copy = CONFIRM_COPY[purpose];

  async function confirm() {
    if (purpose === "disable") {
      if (await run(() => sendJson("DELETE", "/api/account/mfa", { password, code }))) {
        toast.success("Two-factor authentication is off");
        onClose();
      }
      return;
    }
    const result = await run(() =>
      sendJson<{ recoveryCodes: string[] }>("POST", "/api/account/mfa/recovery-codes", { password, code }),
    );
    if (result) {
      setRecoveryCodes(result.recoveryCodes);
    }
  }

  if (recoveryCodes) {
    return <RecoveryCodesDialog codes={recoveryCodes} onClose={onClose} />;
  }
  return (
    <Dialog
      size="sm"
      title={copy.title}
      description={copy.description}
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="mfa-confirm-form" isBusy={isPending}>
            {copy.submit}
          </Button>
        </>
      }
    >
      <form
        id="mfa-confirm-form"
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void confirm();
        }}
      >
        <PasswordField label="Your password" value={password} onChange={setPassword} />
        <CodeInput value={code} onChange={setCode} />
        <FormError>{error}</FormError>
      </form>
    </Dialog>
  );
}

function RecoveryCodesDialog({ codes, onClose }: { readonly codes: readonly string[]; readonly onClose: () => void }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      toast.success("Codes copied");
    } catch {
      toast.error("Copying is blocked in this browser. Select the codes and copy them by hand.");
    }
  }

  return (
    <Dialog
      isAlert
      size="sm"
      title="Save your recovery codes"
      description="Each one opens your account once when you do not have your phone. They are not shown again."
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => void copy()}>
            Copy codes
          </Button>
          <Button type="button" onClick={onClose}>
            I saved them
          </Button>
        </>
      }
    >
      <ul aria-label="Recovery codes" className="grid grid-cols-1 gap-x-6 gap-y-2 font-mono text-sm sm:grid-cols-2">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
    </Dialog>
  );
}
