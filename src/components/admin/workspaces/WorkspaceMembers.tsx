"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { FormError } from "@/components/account/AuthCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { fetchJson, sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";
import { usePresence } from "@/lib/hooks/use-presence";
import type { MemberPresence, WorkspaceRole } from "@/lib/workspaces";

type Member = { readonly userId: string; readonly name: string | null; readonly email: string; readonly role: WorkspaceRole };

type WorkspaceMembersProps = {
  readonly workspaceId: string;
  readonly currentUserId: string;
  readonly canManage: boolean;
  readonly members: readonly Member[];
};

const ROLES: Record<WorkspaceRole, string> = { OWNER: "Owner", EDITOR: "Member", VIEWER: "Reader" };
const EVERY_MS = 15_000;

/** Who is around, asked every 15 seconds while the tab is visible. */
function usePresentMembers(workspaceId: string) {
  const [present, setPresent] = useState<ReadonlyMap<string, MemberPresence["state"]>>(new Map());
  useEffect(() => {
    const controller = new AbortController();
    const load = () => {
      if (document.visibilityState === "visible") {
        fetchJson<{ present: MemberPresence[] }>(`/api/workspaces/${workspaceId}/presence`, { signal: controller.signal }).then(
          (answer) => setPresent(new Map((answer.present ?? []).map(({ userId, state }) => [userId, state]))),
          () => undefined,
        );
      }
    };
    load();
    const timer = window.setInterval(load, EVERY_MS);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [workspaceId]);
  return present;
}

export function WorkspaceMembers({ workspaceId, currentUserId, canManage, members }: WorkspaceMembersProps) {
  const router = useRouter();
  const present = usePresentMembers(workspaceId);
  usePresence({ kind: "workspace", id: workspaceId }, "viewing");
  const [email, setEmail] = useState("");
  const { isPending, error, run } = useAction();
  const url = `/api/workspaces/${workspaceId}/members`;

  async function change(work: () => Promise<unknown>, done: string) {
    const isDone = await run(work);
    if (isDone) {
      toast.success(done);
      router.refresh();
    }
    return isDone;
  }

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await change(() => sendJson("POST", url, { email }), `${email} is a member now`)) {
      setEmail("");
    }
  }

  async function remove({ userId, email: address }: Member) {
    const isMe = userId === currentUserId;
    if (await run(() => sendJson("DELETE", url, { userId }))) {
      toast.success(isMe ? "You left the workspace" : `${address} was removed`);
      if (isMe && !canManage) {
        router.push("/admin/workspaces");
      }
      router.refresh();
    }
  }

  return (
    <section aria-labelledby="members" className="space-y-4">
      <h2 id="members" className="text-lg font-semibold">
        Members
      </h2>
      <ul className="divide-y divide-border rounded-xl border border-border">
        {members.map((member) => {
          const { userId, name, email: address, role } = member;
          const state = present.get(userId);
          return (
            <li key={userId} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 p-4">
              <div className="min-w-0 space-y-0.5 text-sm">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="truncate font-medium">{name ?? address}</span>
                  {state === "writing" ? <Badge variant="success">Writing now</Badge> : state === "here" ? <Badge variant="info">Here now</Badge> : null}
                </p>
                {name ? <p className="truncate text-muted-foreground">{address}</p> : null}
              </div>
              <div className="flex items-center gap-2">
                {canManage ? (
                  <Select
                    aria-label={`Role of ${name ?? address}`}
                    value={role}
                    disabled={isPending}
                    onChange={(event) => void change(() => sendJson("PATCH", url, { userId, role: event.target.value }), `${name ?? address} has another role now`)}
                  >
                    {Object.entries(ROLES).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <span className="text-sm text-muted-foreground">{ROLES[role]}</span>
                )}
                {canManage || userId === currentUserId ? (
                  <Button type="button" size="sm" variant="outline" disabled={isPending} onClick={() => void remove(member)}>
                    {userId === currentUserId ? "Leave" : "Remove"}
                  </Button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      <FormError>{error}</FormError>
      {canManage ? (
        <form onSubmit={add} className="space-y-2">
          <Label htmlFor="member-email">Add somebody who has an account</Label>
          <div className="flex max-w-md gap-2">
            <Input id="member-email" type="email" required placeholder="name@example.com" value={email} onChange={(event) => setEmail(event.target.value)} />
            <Button type="submit" variant="outline" disabled={isPending}>
              Add
            </Button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
