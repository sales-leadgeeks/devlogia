"use client";

import { signIn } from "next-auth/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { z } from "zod";

import { AuthCard, FormError } from "@/components/account/AuthCard";
import { PasswordField } from "@/components/account/PasswordField";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const INVALID = "Wrong email or password. After several attempts there is a pause: wait a few minutes or reset your password.";

/** Codes from the server and from redirects. Everything unknown gets a neutral text. */
const MESSAGES: Record<string, string> = {
  INVALID,
  CredentialsSignin: INVALID,
  TOO_MANY_ATTEMPTS: "Too many attempts. Wait a few minutes and try again.",
  CODE_INVALID: "This code is not right or was used already. Wait for the next one, or use a recovery code.",
  OAuthNoAccount: "There is no account with this address. Ask an administrator for an invite.",
  OAuthEmailUnverified: "The provider has not confirmed your email address. Confirm it there and try again.",
  OAuthNeedsPassword: "This account uses two-factor authentication. Sign in with your password and a code.",
};
const describeError = (code: string) => MESSAGES[code] ?? "Signing in did not work. Try again in a moment.";

type LoginFormProps = {
  readonly callbackPath: string;
  readonly providers: ReadonlyArray<{ readonly id: string; readonly name: string }>;
  readonly errorCode?: string;
  /** What happened on the page before, for example a new password. */
  readonly notice?: string;
};

export function LoginForm({ callbackPath, providers, errorCode, notice }: LoginFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [needsCode, setNeedsCode] = useState(false);
  const [error, setError] = useState<string | null>(errorCode ? describeError(errorCode) : null);
  const [isPending, setIsPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!z.email().safeParse(email.trim()).success) {
      setError("Please enter a valid email");
      return;
    }

    setError(null);
    setIsPending(true);
    try {
      const result = await signIn("credentials", { email, password, ...(needsCode ? { code } : {}), redirect: false });
      if (!result?.error) {
        router.push(callbackPath);
        router.refresh();
        return;
      }
      if (result.error === "CODE_REQUIRED") {
        setNeedsCode(true);
      } else {
        setError(describeError(result.error));
        setCode("");
      }
    } catch {
      setError("The server could not be reached. Check your connection.");
    }
    setIsPending(false);
  }

  if (needsCode) {
    return (
      <AuthCard title="Enter your code" description="Open your authenticator app, or use one of your recovery codes.">
        <form className="space-y-5" method="post" onSubmit={handleSubmit}>
          <div className="space-y-2">
            <Label htmlFor="code">Code</Label>
            <Input
              id="code"
              name="code"
              required
              autoFocus
              autoComplete="one-time-code"
              autoCapitalize="none"
              spellCheck={false}
              value={code}
              onChange={(event) => setCode(event.target.value)}
              className="h-12 rounded-xl font-mono text-base tracking-widest"
            />
          </div>
          <FormError>{error}</FormError>
          <Button type="submit" className="h-12 w-full rounded-xl" disabled={isPending}>
            {isPending ? "Checking…" : "Continue"}
          </Button>
          <button
            type="button"
            className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
            onClick={() => {
              setNeedsCode(false);
              setPassword("");
              setCode("");
              setError(null);
            }}
          >
            Use another account
          </button>
        </form>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Welcome back" description="Sign in to the console.">
      {notice ? (
        <p role="status" className="rounded-xl border border-emerald-600/40 bg-emerald-600/10 p-3 text-sm">
          {notice}
        </p>
      ) : null}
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
        <PasswordField label="Password" value={password} onChange={setPassword} className="h-12 rounded-xl" />
        <FormError>{error}</FormError>
        <Button type="submit" className="h-12 w-full rounded-xl" disabled={isPending}>
          {isPending ? "Signing in…" : "Sign in"}
        </Button>
        <p className="text-sm">
          <Link href="/admin/forgot-password" className="text-muted-foreground underline underline-offset-4 hover:text-foreground">
            Forgot password?
          </Link>
        </p>
      </form>
      {providers.length > 0 ? (
        <div className="space-y-3 border-t border-border pt-6">
          {providers.map((provider) => (
            <Button
              key={provider.id}
              type="button"
              variant="outline"
              className="h-12 w-full rounded-xl"
              onClick={() => void signIn(provider.id, { callbackUrl: callbackPath })}
            >
              Continue with {provider.name}
            </Button>
          ))}
        </div>
      ) : null}
    </AuthCard>
  );
}
