"use client";

import { FormError } from "@/components/account/AuthCard";
import { Button } from "@/components/ui/button";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";

export function ConnectButton({ tenantId, label }: { readonly tenantId: string; readonly label: string }) {
  const { isPending, error, run } = useAction();

  async function connect() {
    const result = await run(() => sendJson<{ url: string }>("POST", "/api/billing/connect/onboard", { tenantId }));
    if (result) {
      window.location.assign(result.url);
    }
  }

  return (
    <div className="space-y-2">
      <Button type="button" variant="outline" disabled={isPending} onClick={() => void connect()}>
        {label}
      </Button>
      <FormError>{error}</FormError>
    </div>
  );
}
