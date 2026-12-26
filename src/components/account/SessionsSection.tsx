"use client";

import { signOut } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { FormError } from "@/components/account/AuthCard";
import { Section } from "@/components/account/Section";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { LocalTime } from "@/components/ui/local-time";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";

export type AccountSession = {
  readonly id: string;
  readonly device: string;
  readonly ipAddress: string | null;
  readonly createdAt: string;
  readonly lastSeenAt: string;
  readonly isCurrent: boolean;
};

export function SessionsSection({ sessions }: { readonly sessions: readonly AccountSession[] }) {
  const router = useRouter();
  const [isConfirming, setIsConfirming] = useState(false);
  const { isPending, error, run } = useAction();

  async function end(session: AccountSession) {
    if (await run(() => sendJson("DELETE", `/api/account/sessions/${session.id}`))) {
      toast.success(`${session.device} was signed out`);
      router.refresh();
    }
  }

  async function endAll() {
    if (await run(() => sendJson("DELETE", "/api/account/sessions"))) {
      // This session is gone too. The call removes its cookie and opens the login page.
      await signOut({ callbackUrl: "/admin/login" });
    }
  }

  return (
    <Section title="Where you are signed in" description="Do you see a device you do not know? Sign it out and change your password.">
      <ul className="divide-y divide-border rounded-xl border border-border">
        {sessions.map((session) => (
          <li key={session.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-2 font-medium">
                {session.device}
                {session.isCurrent ? <Badge variant="info">This device</Badge> : null}
              </p>
              <p className="text-xs text-muted-foreground">
                Last active <LocalTime value={session.lastSeenAt} />
                {session.ipAddress ? `, from ${session.ipAddress}` : ""}
              </p>
            </div>
            {session.isCurrent ? null : (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isPending}
                aria-label={`Sign out ${session.device}`}
                onClick={() => void end(session)}
              >
                Sign out
              </Button>
            )}
          </li>
        ))}
      </ul>
      <FormError>{error}</FormError>
      <Button type="button" variant="outline" size="sm" onClick={() => setIsConfirming(true)}>
        Sign out everywhere
      </Button>
      {isConfirming ? (
        <ConfirmDialog
          title="Sign out everywhere?"
          description="This device is signed out as well."
          confirmLabel="Sign out everywhere"
          isBusy={isPending}
          onConfirm={() => void endAll()}
          onClose={() => setIsConfirming(false)}
        />
      ) : null}
    </Section>
  );
}
