"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";

type SendAgainButtonProps = { readonly queue: "emails" | "newsletters"; readonly count: number };

export function SendAgainButton({ queue, count }: SendAgainButtonProps) {
  const router = useRouter();
  const { isPending, run } = useAction();

  async function sendAgain() {
    const result = await run(async () => {
      try {
        return await sendJson<{ count: number }>("POST", "/api/admin/emails/send-again", { queue });
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "They could not be queued");
        throw error;
      }
    });
    if (result) {
      toast.success(`${result.count} queued again`);
      router.refresh();
    }
  }

  return (
    <Button type="button" size="sm" variant="outline" aria-disabled={isPending} onClick={() => !isPending && void sendAgain()}>
      Send {count} again<span className="sr-only">, {queue}</span>
    </Button>
  );
}
