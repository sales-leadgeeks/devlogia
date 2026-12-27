"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { FormError } from "@/components/account/AuthCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LocalTime } from "@/components/ui/local-time";
import { Select } from "@/components/ui/select";
import type { PendingInvite } from "@/lib/account/invites";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";
import type { Role } from "@/lib/rbac";

const ROLE_LABELS: Record<Role, string> = {
  superadmin: "Superadmin",
  tenantAdmin: "Tenant admin",
  admin: "Admin",
  editor: "Editor",
  writer: "Writer",
  viewer: "Viewer",
};

const ROLE_HINTS: Record<Role, string> = {
  superadmin: "Can do everything, including accounts and settings.",
  tenantAdmin: "Manages accounts up to editors, workspaces and payments, and edits all content.",
  admin: "Runs the site and all content, but not accounts and settings.",
  editor: "Edits, reviews and publishes everything that is written.",
  writer: "Writes, and sees only their own drafts.",
  viewer: "Reads all content, drafts included, and the statistics. Changes nothing.",
};

type UserSummary = {
  readonly id: string;
  readonly email: string;
  readonly name: string | null;
  readonly role: Role;
  readonly createdAt: string;
  readonly isActive: boolean;
  readonly hasMfa: boolean;
};

type UserRoleManagerProps = {
  readonly users: readonly UserSummary[];
  readonly invites: readonly PendingInvite[];
  readonly currentUserId: string;
  /** Roles the signed-in user may hand out. Accounts with any other role are read-only. */
  readonly assignableRoles: readonly Role[];
  readonly canDelete: boolean;
  readonly search?: ReactNode;
};

type UserAction = "deactivate" | "delete" | "reset_mfa" | "sign_out";
type Confirmation = { readonly action: UserAction; readonly user: UserSummary };
type SharedLink = { readonly url: string; readonly title: string; readonly description: string };

const CONFIRMATIONS: Record<UserAction, { title: (email: string) => string; description: string; label: string; done: string }> = {
  deactivate: {
    title: (email) => `Deactivate ${email}?`,
    description: "They are signed out and cannot sign in until you activate the account again. Their content stays.",
    label: "Deactivate",
    done: "Account deactivated",
  },
  delete: {
    title: (email) => `Delete ${email}?`,
    description: "Name, address and everything else about this person is deleted for good. Their articles stay without a name. To keep somebody out for a while, deactivate the account instead.",
    label: "Delete account",
    done: "User removed",
  },
  reset_mfa: {
    title: (email) => `Turn off two-factor authentication for ${email}?`,
    description: "Only do this when you are sure who is asking. Their password alone will be enough to sign in.",
    label: "Turn off",
    done: "Two-factor authentication turned off",
  },
  sign_out: {
    title: (email) => `Sign out ${email} everywhere?`,
    description: "For a lost or stolen device. They can sign in again.",
    label: "Sign out",
    done: "Signed out everywhere",
  },
};

export function UserRoleManager(props: UserRoleManagerProps) {
  const { users, invites, currentUserId, assignableRoles, canDelete } = props;
  const router = useRouter();
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [link, setLink] = useState<SharedLink | null>(null);
  const { isPending, run } = useAction();

  /** Shows the result and reloads the list, which comes from the server. */
  async function change<T>(work: () => Promise<T>, done: string, description?: string) {
    const result = await run(async () => {
      try {
        return await work();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "That did not work");
        throw error;
      }
    });
    if (result) {
      toast.success(done, { description });
      router.refresh();
    }
    return result;
  }

  async function confirm({ action, user }: Confirmation) {
    const url = `/api/admin/users/${user.id}`;
    const work = {
      deactivate: () => sendJson("PATCH", url, { isActive: false }),
      delete: () => sendJson("DELETE", url),
      reset_mfa: () => sendJson("POST", `${url}/security`, { action }),
      sign_out: () => sendJson("POST", `${url}/security`, { action }),
    }[action];
    await change(work, CONFIRMATIONS[action].done, user.email);
    setConfirmation(null);
  }

  async function createResetLink(user: UserSummary) {
    const result = await change(
      () => sendJson<{ url: string }>("POST", `/api/admin/users/${user.id}/security`, { action: "reset_link" }),
      "Reset link created",
    );
    if (result) {
      setLink({
        url: result.url,
        title: `Reset link for ${user.email}`,
        description: "Send it over a channel you trust. It works once, for 30 minutes.",
      });
    }
  }

  return (
    <div className="space-y-8" data-testid="user-management">
      <InviteForm roles={assignableRoles.filter((role) => role !== "superadmin")} onInvited={setLink} />

      {invites.length > 0 ? (
        <section aria-labelledby="pending-invites" className="space-y-3">
          <h2 id="pending-invites" className="text-base font-semibold">
            Pending invites
          </h2>
          <ul className="divide-y divide-border rounded-xl border border-border">
            {invites.map((invite) => (
              <li key={invite.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                <div className="min-w-0">
                  <p className="break-words font-medium">{invite.email}</p>
                  <p className="text-xs text-muted-foreground">
                    {ROLE_LABELS[invite.role]}, valid until <LocalTime value={invite.expiresAt} />
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isPending || !assignableRoles.includes(invite.role)}
                  onClick={() => void change(() => sendJson("DELETE", `/api/admin/invites/${invite.id}`), "Invite withdrawn", invite.email)}
                >
                  Withdraw
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="members" className="space-y-3" data-testid="user-table">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="members" className="text-base font-semibold">
            Members
          </h2>
          {props.search}
        </div>
        {users.length === 0 ? <p className="text-sm text-muted-foreground">Nobody matches your search.</p> : null}
        <ul className="divide-y divide-border rounded-xl border border-border">
          {users.map((user) => {
            const isReadOnly = user.id === currentUserId || !assignableRoles.includes(user.role);
            return (
              <li key={user.id} className="space-y-3 px-4 py-4 text-sm" data-testid={`user-row-${user.id}`}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 break-words font-medium">
                      {user.name ?? user.email}
                      {user.id === currentUserId ? <Badge variant="info">You</Badge> : null}
                      {user.isActive ? null : <Badge variant="warning">Inactive</Badge>}
                      {user.hasMfa ? <Badge variant="success">Two-factor</Badge> : null}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {user.name ? `${user.email}, ` : ""}joined <LocalTime value={user.createdAt} format="date" />
                    </p>
                  </div>
                  {isReadOnly ? (
                    <span className="text-xs text-muted-foreground">{ROLE_LABELS[user.role]}</span>
                  ) : (
                    <Select
                      className="h-9 w-40"
                      aria-label={`Role for ${user.email}`}
                      value={user.role}
                      disabled={isPending}
                      onChange={(event) => {
                        const role = event.target.value as Role;
                        void change(
                          () => sendJson("PATCH", `/api/admin/users/${user.id}`, { role }),
                          "Role updated",
                          `${user.email} is now ${ROLE_LABELS[role]}.`,
                        );
                      }}
                    >
                      {assignableRoles.map((role) => (
                        <option key={role} value={role}>
                          {ROLE_LABELS[role]}
                        </option>
                      ))}
                    </Select>
                  )}
                </div>
                {isReadOnly ? null : (
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" size="sm" variant="outline" disabled={isPending} onClick={() => void createResetLink(user)}>
                      Reset link
                    </Button>
                    <Button type="button" size="sm" variant="outline" disabled={isPending} onClick={() => setConfirmation({ action: "sign_out", user })}>
                      Sign out
                    </Button>
                    {user.hasMfa ? (
                      <Button type="button" size="sm" variant="outline" disabled={isPending} onClick={() => setConfirmation({ action: "reset_mfa", user })}>
                        Reset two-factor
                      </Button>
                    ) : null}
                    {user.isActive ? (
                      <Button type="button" size="sm" variant="outline" disabled={isPending} onClick={() => setConfirmation({ action: "deactivate", user })}>
                        Deactivate
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isPending}
                        onClick={() => void change(() => sendJson("PATCH", `/api/admin/users/${user.id}`, { isActive: true }), "Account activated", user.email)}
                      >
                        Activate
                      </Button>
                    )}
                    {canDelete ? (
                      <Button type="button" size="sm" variant="outline" disabled={isPending} onClick={() => setConfirmation({ action: "delete", user })}>
                        Delete
                      </Button>
                    ) : null}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {confirmation ? (
        <ConfirmDialog
          title={CONFIRMATIONS[confirmation.action].title(confirmation.user.email)}
          description={CONFIRMATIONS[confirmation.action].description}
          confirmLabel={CONFIRMATIONS[confirmation.action].label}
          isDestructive
          isBusy={isPending}
          onConfirm={() => void confirm(confirmation)}
          onClose={() => setConfirmation(null)}
        />
      ) : null}
      {link ? <LinkDialog link={link} onClose={() => setLink(null)} /> : null}
    </div>
  );
}

function InviteForm({ roles, onInvited }: { readonly roles: readonly Role[]; readonly onInvited: (link: SharedLink) => void }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("editor");
  const { isPending, error, run } = useAction();

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = await run(() => sendJson<{ url: string; emailSent: boolean }>("POST", "/api/admin/invites", { email, role }));
    if (result) {
      setEmail("");
      router.refresh();
      onInvited({
        url: result.url,
        title: `${email} is invited`,
        description: result.emailSent
          ? "We sent an email with this link. You can also pass it on yourself. It works once, for seven days."
          : "This site cannot send email, so pass this link on yourself. It works once, for seven days.",
      });
    }
  }

  return (
    <section aria-labelledby="invite" className="space-y-3 rounded-xl border border-border p-4">
      <h2 id="invite" className="text-base font-semibold">
        Invite somebody
      </h2>
      <form className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] sm:items-end" onSubmit={handleSubmit} data-testid="user-invite-form">
        <div className="space-y-2">
          <Label htmlFor="invite-email">Email</Label>
          <Input
            id="invite-email"
            type="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="editor@example.com"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="invite-role">Role</Label>
          <Select id="invite-role" aria-describedby="invite-role-hint" value={role} onChange={(event) => setRole(event.target.value as Role)}>
            {roles.map((option) => (
              <option key={option} value={option}>
                {ROLE_LABELS[option]}
              </option>
            ))}
          </Select>
        </div>
        <Button type="submit" disabled={isPending}>
          {isPending ? "Sending…" : "Send invite"}
        </Button>
        <p id="invite-role-hint" aria-live="polite" className="text-xs text-muted-foreground sm:col-span-3">
          {ROLE_LABELS[role]}: {ROLE_HINTS[role]}
        </p>
      </form>
      <FormError>{error}</FormError>
    </section>
  );
}

function LinkDialog({ link, onClose }: { readonly link: SharedLink; readonly onClose: () => void }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(link.url);
      toast.success("Link copied");
    } catch {
      toast.error("Copying is blocked in this browser. Select the link and copy it by hand.");
    }
  }

  return (
    <Dialog
      title={link.title}
      description={link.description}
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Done
          </Button>
          <Button type="button" onClick={() => void copy()}>
            Copy link
          </Button>
        </>
      }
    >
      <div className="space-y-2">
        <Label htmlFor="shared-link">Link</Label>
        <Input id="shared-link" readOnly value={link.url} onFocus={(event) => event.target.select()} />
      </div>
    </Dialog>
  );
}
