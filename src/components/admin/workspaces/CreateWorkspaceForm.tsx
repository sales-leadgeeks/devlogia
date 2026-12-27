"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { FormError } from "@/components/account/AuthCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";

export function CreateWorkspaceForm({ tenantId }: { readonly tenantId: string }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const { isPending, error, run } = useAction();

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = await run(() => sendJson<{ workspace: { id: string } }>("POST", "/api/workspaces", { tenantId, name }));
    if (result) {
      toast.success(`${name} is ready. Add the people who belong to it.`);
      router.push(`/admin/workspaces/${result.workspace.id}`);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3 rounded-xl border border-border bg-muted/20 p-5">
      <Label htmlFor="workspace-name">New workspace</Label>
      <div className="flex max-w-md gap-2">
        <Input id="workspace-name" required minLength={3} maxLength={191} placeholder="Engineering" value={name} onChange={(event) => setName(event.target.value)} />
        <Button type="submit" disabled={isPending}>
          Create
        </Button>
      </div>
      <FormError>{error}</FormError>
    </form>
  );
}
