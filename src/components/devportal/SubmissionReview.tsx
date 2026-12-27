"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { FormError } from "@/components/account/AuthCard";
import { SubmissionStatus, submissionName } from "@/components/devportal/SubmissionStatus";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { LocalTime } from "@/components/ui/local-time";
import { Textarea } from "@/components/ui/textarea";
import { sendJson } from "@/lib/client/fetch-json";
import type { Submission } from "@/lib/devportal/submissions";
import { useAction } from "@/lib/hooks/use-action";

const DONE = { approved: "is in the catalogue now", draft: "goes back to its author", rejected: "was rejected" } as const;

/** One submission with what a reviewer needs to decide. */
export function SubmissionReview({ submission }: { readonly submission: Submission }) {
  const router = useRouter();
  const [notes, setNotes] = useState(submission.notes ?? "");
  const { isPending, error, run } = useAction();
  const { id, updatedAt, badges } = submission;
  const name = submissionName(submission);

  async function decide(status: keyof typeof DONE) {
    if (await run(() => sendJson("POST", `/api/devportal/submissions/${id}/review`, { status, notes, badges, expectedUpdatedAt: updatedAt }))) {
      toast.success(`${name} ${DONE[status]}`);
      router.refresh();
    }
  }

  return (
    <article aria-label={name} className="space-y-4 rounded-xl border border-border p-5 text-sm">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 className="text-base font-semibold">
            {name} {submission.version}
          </h2>
          <p className="break-all text-muted-foreground">
            <a href={submission.repoUrl} target="_blank" rel="noreferrer" className="underline underline-offset-4">
              {submission.repoUrl}
            </a>
            , sent <LocalTime value={submission.createdAt} />
          </p>
        </div>
        <SubmissionStatus status={submission.status} />
      </header>
      <p>
        <span className="font-medium">Wants to:</span> {submission.scopes.join(", ") || "nothing special"}
      </p>
      <details>
        <summary className="cursor-pointer font-medium">Manifest</summary>
        <pre tabIndex={0} className="mt-2 max-h-80 overflow-auto rounded-lg bg-muted/40 p-3 text-xs">
          {submission.manifest}
        </pre>
      </details>
      <div className="space-y-2">
        <Label htmlFor={`notes-${id}`}>Note for the author</Label>
        <Textarea id={`notes-${id}`} maxLength={5_000} className="min-h-20" value={notes} onChange={(event) => setNotes(event.target.value)} />
      </div>
      <FormError>{error}</FormError>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" isBusy={isPending} onClick={() => void decide("approved")}>
          Approve
        </Button>
        <Button type="button" size="sm" variant="outline" isBusy={isPending} disabled={!notes.trim()} onClick={() => void decide("draft")}>
          Ask for changes
        </Button>
        <Button type="button" size="sm" variant="outline" isBusy={isPending} onClick={() => void decide("rejected")}>
          Reject
        </Button>
      </div>
    </article>
  );
}
