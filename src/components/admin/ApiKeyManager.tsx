"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { FormError } from "@/components/account/AuthCard";
import { EmptyList } from "@/components/admin/list-controls";
import { PageHeader } from "@/components/admin/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LocalTime } from "@/components/ui/local-time";
import { Select } from "@/components/ui/select";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";
import {
  AVAILABLE_SCOPES,
  ROTATION_OVERLAP_HOURS,
  type ApiKeyScope,
  type PublicApiKey,
} from "@/lib/security/api-key-scopes";

type ApiKeyManagerProps = {
  readonly keys: readonly PublicApiKey[];
  /** Whether the signed-in user may issue, rotate and revoke keys. */
  readonly canManage: boolean;
  /** Scopes they may put on a key. */
  readonly grantableScopes: readonly ApiKeyScope[];
};

type Issued = { readonly name: string; readonly secret: string };
type Confirmation = { readonly action: "rotate" | "revoke"; readonly key: PublicApiKey };

export function ApiKeyManager({ keys, canManage, grantableScopes }: ApiKeyManagerProps) {
  const router = useRouter();
  const [now] = useState(() => Date.now());
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [issued, setIssued] = useState<Issued | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const { isPending, error, run } = useAction();

  const fromEnvironment = keys.filter((key) => key.source === "env");
  const managed = keys.filter((key) => key.source === "managed");
  const isExpired = (key: PublicApiKey) => key.expiresAt !== null && new Date(key.expiresAt).getTime() <= now;

  async function confirm({ action, key }: Confirmation) {
    const url = `/api/admin/api-keys/${key.id}`;
    const result = await run(() =>
      action === "rotate"
        ? sendJson<{ secretKey: string }>("POST", `${url}/rotate`)
        : sendJson<{ secretKey?: string }>("DELETE", url),
    );
    if (result) {
      setConfirmation(null);
      if (result.secretKey) {
        setIssued({ name: key.name, secret: result.secretKey });
      } else {
        toast.success("Key revoked");
      }
      router.refresh();
    }
  }

  return (
    <>
      <PageHeader
        title="API keys"
        actions={
          canManage ? (
            <Button type="button" onClick={() => setIsFormOpen(true)}>
              Issue a key
            </Button>
          ) : null
        }
      >
        For programs that read or write content. Every key can do only what its scopes allow.
      </PageHeader>

      <section aria-labelledby="managed-keys" className="space-y-3">
        <h2 id="managed-keys" className="text-base font-semibold">
          Issued keys
        </h2>
        {managed.length === 0 ? (
          <EmptyList>
            No keys yet.{canManage ? " Issue one for each program, so you can revoke them one by one." : ""}
          </EmptyList>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {managed.map((key) => {
              const isActive = key.status === "active" && !isExpired(key);
              return (
                <KeyRow
                  key={key.id}
                  record={key}
                  badge={
                    <Badge variant={isActive ? "success" : "warning"}>
                      {key.status === "revoked" ? "Revoked" : isExpired(key) ? "Expired" : "Active"}
                    </Badge>
                  }
                  details={
                    <>
                      Created <LocalTime value={key.createdAt} format="date" />, last used{" "}
                      {key.lastUsedAt ? <LocalTime value={key.lastUsedAt} /> : "never"},{" "}
                      {key.expiresAt ? (
                        <>
                          expires <LocalTime value={key.expiresAt} format="date" />
                        </>
                      ) : (
                        "never expires"
                      )}
                    </>
                  }
                  actions={
                    canManage && key.status === "active" ? (
                      <>
                        {isActive ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setConfirmation({ action: "rotate", key })}
                          >
                            Rotate<span className="sr-only"> {key.name}</span>
                          </Button>
                        ) : null}
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setConfirmation({ action: "revoke", key })}
                        >
                          Revoke<span className="sr-only"> {key.name}</span>
                        </Button>
                      </>
                    ) : null
                  }
                />
              );
            })}
          </ul>
        )}
      </section>

      {fromEnvironment.length > 0 ? (
        <section aria-labelledby="environment-keys" className="space-y-3">
          <h2 id="environment-keys" className="text-base font-semibold">
            Keys from the environment
          </h2>
          <p className="text-sm text-muted-foreground">Set on the server. Change them there.</p>
          <ul className="divide-y divide-border rounded-xl border border-border">
            {fromEnvironment.map((key) => (
              <KeyRow key={key.id} record={key} badge={<Badge variant="success">Active</Badge>} />
            ))}
          </ul>
        </section>
      ) : null}

      {isFormOpen ? (
        <IssueDialog
          grantableScopes={grantableScopes}
          onClose={() => setIsFormOpen(false)}
          onIssued={(result) => {
            setIsFormOpen(false);
            setIssued(result);
            router.refresh();
          }}
        />
      ) : null}
      {issued ? <SecretDialog issued={issued} onClose={() => setIssued(null)} /> : null}
      {confirmation ? (
        <ConfirmDialog
          title={
            confirmation.action === "rotate"
              ? `Rotate “${confirmation.key.name}”?`
              : `Revoke “${confirmation.key.name}”?`
          }
          description={
            confirmation.action === "rotate"
              ? `You get a new secret now. The current one keeps working for ${ROTATION_OVERLAP_HOURS} hours, so you can replace it without a gap.`
              : "Programs that use this key lose access immediately. This cannot be undone."
          }
          confirmLabel={confirmation.action === "rotate" ? "Rotate key" : "Revoke key"}
          isDestructive={confirmation.action === "revoke"}
          isBusy={isPending}
          onClose={() => setConfirmation(null)}
          onConfirm={() => void confirm(confirmation)}
        >
          {error ? <FormError>{error}</FormError> : null}
        </ConfirmDialog>
      ) : null}
    </>
  );
}

type KeyRowProps = {
  readonly record: PublicApiKey;
  readonly badge: ReactNode;
  readonly details?: ReactNode;
  readonly actions?: ReactNode;
};

function KeyRow({ record, badge, details, actions }: KeyRowProps) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-4">
      <div className="min-w-0 space-y-1.5">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          {record.name} {badge}
        </p>
        <p className="break-all font-mono text-xs text-muted-foreground">{record.displayKey}</p>
        <p className="text-xs text-muted-foreground">Scopes: {record.scopes.join(", ")}</p>
        {details ? <p className="text-xs text-muted-foreground">{details}</p> : null}
      </div>
      {actions ? <div className="flex gap-2">{actions}</div> : null}
    </li>
  );
}

type IssueDialogProps = {
  readonly grantableScopes: readonly ApiKeyScope[];
  readonly onClose: () => void;
  readonly onIssued: (issued: Issued) => void;
};

function IssueDialog({ grantableScopes, onClose, onIssued }: IssueDialogProps) {
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<readonly ApiKeyScope[]>(["posts:read"]);
  const [expiresDays, setExpiresDays] = useState("30");
  const { isPending, error, run } = useAction();

  async function issue() {
    const result = await run(() =>
      sendJson<{ secretKey: string }>("POST", "/api/admin/api-keys", {
        name,
        scopes,
        expiresDays: expiresDays === "never" ? null : Number(expiresDays),
      }),
    );
    if (result) {
      onIssued({ name, secret: result.secretKey });
    }
  }

  return (
    <Dialog
      title="Issue an API key"
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="issue-key" isBusy={isPending} disabled={scopes.length === 0}>
            {isPending ? "Issuing…" : "Issue key"}
          </Button>
        </>
      }
    >
      <form
        id="issue-key"
        className="space-y-5"
        onSubmit={(event) => {
          event.preventDefault();
          void issue();
        }}
      >
        <div className="space-y-2">
          <Label htmlFor="key-name">What is it for?</Label>
          <Input
            id="key-name"
            required
            maxLength={120}
            placeholder="Deployment script"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-medium">Scopes</legend>
          {AVAILABLE_SCOPES.filter(({ scope }) => grantableScopes.includes(scope)).map(
            ({ scope, label, description }) => (
              <label
                key={scope}
                className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 has-checked:border-primary has-checked:bg-primary/5"
              >
                <input
                  type="checkbox"
                  className="mt-1 size-4"
                  checked={scopes.includes(scope)}
                  onChange={(event) =>
                    setScopes(event.target.checked ? [...scopes, scope] : scopes.filter((item) => item !== scope))
                  }
                />
                <span>
                  <span className="block font-medium">{label}</span>
                  <span className="block text-xs text-muted-foreground">{description}</span>
                </span>
              </label>
            ),
          )}
        </fieldset>
        <div className="space-y-2">
          <Label htmlFor="key-expiration">Expires after</Label>
          <Select id="key-expiration" value={expiresDays} onChange={(event) => setExpiresDays(event.target.value)}>
            <option value="7">7 days</option>
            <option value="30">30 days</option>
            <option value="90">90 days</option>
            <option value="365">1 year</option>
            {grantableScopes.includes("admin:full") ? <option value="never">Never</option> : null}
          </Select>
        </div>
        <FormError>{error}</FormError>
      </form>
    </Dialog>
  );
}

function SecretDialog({ issued, onClose }: { readonly issued: Issued; readonly onClose: () => void }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(issued.secret);
      toast.success("Key copied");
    } catch {
      toast.error("Copying is blocked in this browser. Select the key and copy it by hand.");
    }
  }

  return (
    <Dialog
      // Not closed by a click next to it: the key would be gone.
      isAlert
      title={`Key for “${issued.name}”`}
      description="Copy it now. It is stored in a form nobody can read, so it cannot be shown again."
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => void copy()}>
            Copy key
          </Button>
          <Button type="button" onClick={onClose}>
            I have stored it
          </Button>
        </>
      }
    >
      <div className="space-y-2">
        <Label htmlFor="new-key">Key</Label>
        <Input
          id="new-key"
          readOnly
          value={issued.secret}
          className="font-mono text-xs"
          onFocus={(event) => event.target.select()}
        />
      </div>
    </Dialog>
  );
}
