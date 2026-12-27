"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";

export function DeleteFeedbackButton({ id, title }: { readonly id: string; readonly title: string }) {
  const router = useRouter();
  const { isPending, run } = useAction();
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={isPending}
      onClick={async () => {
        if (await run(() => sendJson("DELETE", `/api/admin/feedback/${id}`))) {
          toast.success("Note deleted");
          router.refresh();
        } else {
          toast.error("The note could not be deleted. Try again.");
        }
      }}
    >
      Delete<span className="sr-only"> note about {title}</span>
    </Button>
  );
}
