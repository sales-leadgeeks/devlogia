"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { PluginDialog, type EditablePlugin, type OrganizationOption } from "@/components/admin/plugins/PluginDialog";
import { FormError } from "@/components/account/AuthCard";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatMoney, parseMoney, toDecimal } from "@/lib/billing/money";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";
import type { CatalogueEntry, Price } from "@/lib/plugins/catalogue";

type PluginActionsProps = {
  readonly plugin: EditablePlugin & Pick<CatalogueEntry, "price" | "isInstalled" | "canInstall">;
  readonly tenantId: string;
  readonly organizations: readonly OrganizationOption[];
  /** Whether the marketplace is on and payments are set up. */
  readonly canSell: boolean;
};

export function PluginActions({ plugin, tenantId, organizations, canSell }: PluginActionsProps) {
  const router = useRouter();
  const [open, setOpen] = useState<"edit" | "price" | "delete" | null>(null);
  const { isPending, error, run } = useAction();
  const { id, name, price, isInstalled, canInstall } = plugin;

  async function change(work: () => Promise<unknown>, done: string) {
    if (await run(work)) {
      toast.success(done);
      setOpen(null);
      router.refresh();
    }
  }

  async function buy() {
    const result = await run(() => sendJson<{ url: string }>("POST", "/api/billing/checkout", { pluginId: id, tenantId }));
    if (result) {
      window.location.assign(result.url);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {isInstalled ? (
          <Button type="button" size="sm" variant="outline" isBusy={isPending} onClick={() => void change(() => sendJson("DELETE", `/api/plugins/${id}/install`, { tenantId }), `${name} is no longer in use`)}>
            Remove
          </Button>
        ) : canInstall ? (
          <Button type="button" size="sm" isBusy={isPending} onClick={() => void change(() => sendJson("POST", `/api/plugins/${id}/install`, { tenantId }), `${name} is in use`)}>
            Use it
          </Button>
        ) : canSell ? (
          <Button type="button" size="sm" isBusy={isPending} onClick={() => void buy()}>
            Buy for {formatMoney(price!.cents, price!.currency)}
          </Button>
        ) : (
          <p className="text-xs text-muted-foreground">Payments are not set up.</p>
        )}
        {canSell ? (
          <Button type="button" size="sm" variant="outline" aria-label={`Price of ${name}`} onClick={() => setOpen("price")}>
            Price
          </Button>
        ) : null}
        <Button type="button" size="sm" variant="outline" aria-label={`Change ${name}`} onClick={() => setOpen("edit")}>
          Change
        </Button>
        <Button type="button" size="sm" variant="ghost" aria-label={`Delete ${name}`} onClick={() => setOpen("delete")}>
          Delete
        </Button>
      </div>
      {open === null ? <FormError>{error}</FormError> : null}
      {open === "edit" ? <PluginDialog plugin={plugin} organizations={organizations} onClose={() => setOpen(null)} /> : null}
      {open === "price" ? (
        <PriceDialog
          name={name}
          price={price}
          hasPublisher={plugin.publisherTenantId !== null}
          isPending={isPending}
          error={error}
          onClose={() => setOpen(null)}
          onSave={(next) => void change(() => sendJson("PUT", `/api/plugins/${id}/price`, { price: next }), next ? `${name} costs ${formatMoney(next.cents, next.currency)} now` : `${name} is free now`)}
        />
      ) : null}
      {open === "delete" ? (
        <ConfirmDialog
          title={`Delete ${name} from the catalogue?`}
          description="It disappears for every organization. A plugin that was sold cannot be deleted."
          confirmLabel="Delete plugin"
          isDestructive
          isBusy={isPending}
          onClose={() => setOpen(null)}
          onConfirm={() => void change(() => sendJson("DELETE", `/api/plugins/${id}`), `${name} was deleted`)}
        >
          <FormError>{error}</FormError>
        </ConfirmDialog>
      ) : null}
    </div>
  );
}

type PriceDialogProps = {
  readonly name: string;
  readonly price: Price | null;
  readonly hasPublisher: boolean;
  readonly isPending: boolean;
  readonly error: string | null;
  readonly onClose: () => void;
  readonly onSave: (price: Price | null) => void;
};

function PriceDialog({ name, price, hasPublisher, isPending, error, onClose, onSave }: PriceDialogProps) {
  const [currency, setCurrency] = useState(price?.currency ?? "usd");
  const [amount, setAmount] = useState(price ? toDecimal(price.cents, price.currency) : "");
  const [problem, setProblem] = useState<string | null>(null);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!amount.trim()) {
      onSave(null);
      return;
    }
    const cents = parseMoney(amount, currency);
    if (cents === null || cents < 50) {
      setProblem(cents === null ? "Enter an amount such as 12.50 and a currency such as usd." : "The smallest price is 0.50.");
      return;
    }
    setProblem(null);
    onSave({ cents, currency: currency.toLowerCase() });
  }

  return (
    <Dialog title={`Price of ${name}`} description="Organizations pay once. Those who have it keep it." size="sm" onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <div className="flex gap-3">
          <div className="flex-1 space-y-2">
            <Label htmlFor="price-amount">Amount</Label>
            <Input id="price-amount" inputMode="decimal" placeholder="Free" value={amount} onChange={(event) => setAmount(event.target.value)} />
          </div>
          <div className="w-24 space-y-2">
            <Label htmlFor="price-currency">Currency</Label>
            <Input id="price-currency" maxLength={3} value={currency} onChange={(event) => setCurrency(event.target.value)} />
          </div>
        </div>
        {hasPublisher ? null : (
          <p className="rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 text-sm">
            Nobody is named as its publisher, so this site keeps everything it sells for. To pay its author, first choose their organization under Change.
          </p>
        )}
        <FormError>{problem ?? error}</FormError>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" isBusy={isPending}>
            Save price
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
