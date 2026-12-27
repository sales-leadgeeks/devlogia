"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { FormError } from "@/components/account/AuthCard";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";
import type { CatalogueEntry } from "@/lib/plugins/catalogue";

export type EditablePlugin = Pick<CatalogueEntry, "id" | "name" | "version" | "summary" | "websiteUrl" | "repositoryUrl" | "visibility" | "publisherTenantId">;
export type OrganizationOption = { readonly id: string; readonly name: string };

type PluginDialogProps = {
  /** Null adds a plugin. */
  readonly plugin: EditablePlugin | null;
  readonly organizations: readonly OrganizationOption[];
  readonly onClose: () => void;
};

const TEXTS = [
  { name: "name", label: "Name", isRequired: true, minLength: 3, maxLength: 191 },
  { name: "version", label: "Version", isRequired: true, maxLength: 32 },
  { name: "summary", label: "What it does", maxLength: 512 },
  { name: "websiteUrl", label: "Website", type: "url", maxLength: 512 },
  { name: "repositoryUrl", label: "Source code", type: "url", maxLength: 512 },
] as const;

export function PluginDialog({ plugin, organizations, onClose }: PluginDialogProps) {
  const router = useRouter();
  const { isPending, error, run } = useAction();

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries([...new FormData(event.currentTarget)].map(([name, value]) => [name, String(value).trim() || null]));
    const saved = await run(() => sendJson(plugin ? "PATCH" : "POST", plugin ? `/api/plugins/${plugin.id}` : "/api/plugins", values));
    if (saved) {
      toast.success(plugin ? `${values.name} was changed` : `${values.name} is in the catalogue`);
      onClose();
      router.refresh();
    }
  }

  return (
    <Dialog title={plugin ? `Change ${plugin.name}` : "Add a plugin"} onClose={onClose}>
      <form onSubmit={(event) => void save(event)} className="space-y-4">
        {TEXTS.map(({ name, label, isRequired = false, ...rest }: (typeof TEXTS)[number] & { isRequired?: boolean }) => (
          <div key={name} className="space-y-2">
            <Label htmlFor={`plugin-${name}`}>{label}</Label>
            <Input id={`plugin-${name}`} name={name} required={isRequired} defaultValue={plugin?.[name] ?? (name === "version" ? "1.0.0" : "")} {...rest} />
          </div>
        ))}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="plugin-visibility">Who sees it</Label>
            <Select id="plugin-visibility" name="visibility" defaultValue={plugin?.visibility ?? "PRIVATE"}>
              <option value="PRIVATE">Its publisher, and who has it</option>
              <option value="PUBLIC">Every organization</option>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="plugin-publisher">Publisher</Label>
            <Select id="plugin-publisher" name="publisherTenantId" defaultValue={plugin ? (plugin.publisherTenantId ?? "") : organizations[0]?.id}>
              <option value="">Nobody here</option>
              {organizations.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </Select>
          </div>
        </div>
        <FormError>{error}</FormError>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={isPending}>
            {plugin ? "Save changes" : "Add plugin"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function AddPluginButton({ organizations }: Pick<PluginDialogProps, "organizations">) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <Button type="button" size="sm" onClick={() => setIsOpen(true)}>
        Add a plugin
      </Button>
      {isOpen ? <PluginDialog plugin={null} organizations={organizations} onClose={() => setIsOpen(false)} /> : null}
    </>
  );
}
