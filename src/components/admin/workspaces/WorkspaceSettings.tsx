"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { FormError } from "@/components/account/AuthCard";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";

export function WorkspaceSettings({ id, name: savedName }: { readonly id: string; readonly name: string }) {
  const router = useRouter();
  const [name, setName] = useState(savedName);
  const [isDeleting, setIsDeleting] = useState(false);
  const { isPending, error, run } = useAction();

  async function rename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await run(() => sendJson("PATCH", `/api/workspaces/${id}`, { name }))) {
      toast.success("Name saved");
      router.refresh();
    }
  }

  async function remove() {
    const isDone = await run(() => sendJson("DELETE", `/api/workspaces/${id}`));
    setIsDeleting(false);
    if (isDone) {
      toast.success("Workspace deleted");
      router.push("/admin/workspaces");
      router.refresh();
    }
  }

  return (
    <section aria-labelledby="workspace-settings" className="space-y-4 border-t border-border pt-6">
      <h2 id="workspace-settings" className="text-lg font-semibold">
        Settings
      </h2>
      <form onSubmit={rename} className="space-y-2">
        <Label htmlFor="workspace-name">Name</Label>
        <div className="flex max-w-md gap-2">
          <Input id="workspace-name" required minLength={3} maxLength={191} value={name} onChange={(event) => setName(event.target.value)} />
          <Button type="submit" variant="outline" isBusy={isPending} disabled={name === savedName}>
            Save
          </Button>
        </div>
      </form>
      <FormError>{error}</FormError>
      <Button type="button" variant="outline" onClick={() => setIsDeleting(true)}>
        Delete workspace
      </Button>
      {isDeleting ? (
        <ConfirmDialog
          title={`Delete “${savedName}”?`}
          description="The group is gone for everybody. Articles and accounts stay as they are."
          confirmLabel="Delete workspace"
          isDestructive
          isBusy={isPending}
          onClose={() => setIsDeleting(false)}
          onConfirm={() => void remove()}
        />
      ) : null}
    </section>
  );
}
