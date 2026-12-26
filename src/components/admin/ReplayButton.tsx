"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { fetchJson } from "@/lib/client/fetch-json";

export function ReplayButton({ id }: { readonly id: string }) {
  const router = useRouter();
  const [isBusy, setIsBusy] = useState(false);

  async function replay() {
    setIsBusy(true);
    try {
      await fetchJson(`/api/admin/webhooks/deliveries/${id}/replay`, { method: "POST" });
      toast.success("Queued for delivery");
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not send it again");
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <Button type="button" size="sm" variant="outline" disabled={isBusy} onClick={() => void replay()}>
      Send again
    </Button>
  );
}
