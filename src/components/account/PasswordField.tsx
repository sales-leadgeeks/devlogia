"use client";

import { useId, useState } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MIN_PASSWORD_LENGTH, passwordProblem } from "@/lib/account/password-policy";

type PasswordFieldProps = {
  readonly label: string;
  readonly name?: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** For a new password: says while typing whether it is good enough. */
  readonly isNew?: boolean;
  readonly email?: string;
  readonly className?: string;
};

export function PasswordField({ label, name = "password", value, onChange, isNew, email, className }: PasswordFieldProps) {
  const id = useId();
  const [isVisible, setIsVisible] = useState(false);
  const problem = isNew && value ? passwordProblem(value, email) : null;

  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-3">
        <Label htmlFor={id}>{label}</Label>
        <button
          type="button"
          aria-pressed={isVisible}
          onClick={() => setIsVisible((current) => !current)}
          className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
        >
          {isVisible ? "Hide" : "Show"} characters
        </button>
      </div>
      <Input
        id={id}
        name={name}
        type={isVisible ? "text" : "password"}
        required
        autoComplete={isNew ? "new-password" : "current-password"}
        aria-describedby={isNew ? `${id}-hint` : undefined}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={className}
      />
      {isNew ? (
        <p id={`${id}-hint`} role="status" className="text-xs text-muted-foreground">
          {problem ?? (value ? "Good password." : `At least ${MIN_PASSWORD_LENGTH} characters. A few unrelated words are easy to remember.`)}
        </p>
      ) : null}
    </div>
  );
}
