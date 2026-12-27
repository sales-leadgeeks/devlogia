"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";

export function DeleteFeedbackButton({ id, title }: { readonly id: string; readonly title: string }) {
  const router = useRouter();
  const [isAsking, setIsAsking] = useState(false);
  const { isPending, run } = useAction();

  async function remove() {
    if (await run(() => sendJson("DELETE", `/api/admin/feedback/${id}`))) {
      setIsAsking(false);
      toast.success("Note deleted");
      router.refresh();
    } else {
      toast.error("The note could not be deleted. Try again.");
    }
  }

  return (
    <>
      <Button type="button" size="sm" variant="outline" onClick={() => setIsAsking(true)}>
        Delete<span className="sr-only"> note about {title}</span>
      </Button>
      {isAsking ? (
        <ConfirmDialog
          title="Delete this note?"
          description="It is gone for good."
          confirmLabel="Delete note"
          isDestructive
          isBusy={isPending}
          onClose={() => setIsAsking(false)}
          onConfirm={() => void remove()}
        />
      ) : null}
    </>
  );
}
