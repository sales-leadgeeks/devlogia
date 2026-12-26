"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";
import type { JobOutcome } from "@/lib/jobs/runner";

export function RunJobButton({ name }: { readonly name: string }) {
  const router = useRouter();
  const { isPending, run } = useAction();

  async function start() {
    const result = await run(async () => {
      try {
        return await sendJson<{ outcome: JobOutcome }>("POST", `/api/admin/jobs/${name}`);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "The job could not be started");
        throw error;
      }
    });
    if (result?.outcome.status === "failed") {
      toast.error("The job failed", { description: result.outcome.error });
    } else if (result) {
      toast.success("Done");
    }
    router.refresh();
  }

  return (
    <Button type="button" size="sm" variant="outline" disabled={isPending} onClick={() => void start()}>
      {isPending ? "Running…" : "Run now"}
      <span className="sr-only"> {name}</span>
    </Button>
  );
}
