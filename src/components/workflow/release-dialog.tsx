"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { publishChecklist } from "@/components/workflow/publish-checklist";
import { ScheduleField } from "@/components/workflow/schedule-field";
import type { ContentKind } from "@/lib/cms/lifecycle";
import { cn } from "@/lib/utils";

type Release = { readonly publishedAt?: string; readonly override?: boolean };

type ReleaseDialogProps = {
  readonly kind: ContentKind;
  /** The content for the checklist. Lists that only know the title leave it out. */
  readonly content?: Parameters<typeof publishChecklist>[1];
  readonly action: "publish" | "schedule";
  /** Nobody approved it yet. */
  readonly needsOverride: boolean;
  readonly scheduledFor: string | null;
  readonly isBusy: boolean;
  readonly onConfirm: (release: Release) => void;
  readonly onClose: () => void;
};

const isFuture = (date: string | null) => date !== null && new Date(date).getTime() > Date.now();

/** The last look before something goes live, now or later. */
export function ReleaseDialog(props: ReleaseDialogProps) {
  const { kind, content, action, needsOverride, isBusy, onConfirm, onClose } = props;
  const [publishAt, setPublishAt] = useState<string | null>(() => (isFuture(props.scheduledFor) ? props.scheduledFor : null));
  const [isOverrideAccepted, setIsOverrideAccepted] = useState(false);

  const items = content ? publishChecklist(kind, content) : [];
  const isBlocked = items.some((item) => item.isRequired && !item.isDone);
  const isScheduling = action === "schedule";
  const hasValidTime = !isScheduling || isFuture(publishAt);
  const canConfirm = !isBlocked && hasValidTime && (!needsOverride || isOverrideAccepted);

  return (
    <Dialog
      title={`${isScheduling ? "Schedule" : "Publish"} this ${kind}`}
      description={isScheduling ? "It goes live by itself at the time you choose." : "Readers can see it right away."}
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            isBusy={isBusy}
            disabled={!canConfirm}
            onClick={() =>
              onConfirm({
                ...(isScheduling && publishAt ? { publishedAt: publishAt } : {}),
                ...(needsOverride ? { override: true } : {}),
              })
            }
          >
            {isScheduling ? "Confirm schedule" : "Publish now"}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {isScheduling ? (
          <div className="space-y-2">
            <ScheduleField label="Publish at" value={publishAt} onChange={setPublishAt} />
            {publishAt && !hasValidTime ? (
              <p role="alert" className="text-xs text-destructive">
                Choose a time in the future.
              </p>
            ) : null}
          </div>
        ) : null}

        {items.length > 0 ? (
          <ul aria-label="Publish checklist" className="space-y-2">
            {items.map((item) => (
              <li key={item.id} className="flex gap-3">
                <span
                  aria-hidden="true"
                  className={cn(
                    "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white",
                    item.isDone ? "bg-emerald-700" : item.isRequired ? "bg-red-600" : "bg-amber-600",
                  )}
                >
                  {item.isDone ? "✓" : "!"}
                </span>
                <span>
                  <span className="font-medium">{item.label}</span>
                  <span className="sr-only">{item.isDone ? ": done" : ": not yet"}</span>
                  {item.isDone ? null : <span className="block text-xs text-muted-foreground">{item.hint}</span>}
                </span>
              </li>
            ))}
          </ul>
        ) : null}

        {needsOverride ? (
          <label className="flex gap-3 rounded-lg border border-amber-500/50 bg-amber-500/10 p-3">
            <input
              type="checkbox"
              className="mt-0.5 size-4 shrink-0"
              checked={isOverrideAccepted}
              onChange={(event) => setIsOverrideAccepted(event.target.checked)}
            />
            <span>
              <span className="font-medium">Publish without a review</span>
              <span className="block text-xs text-muted-foreground">
                Nobody has approved this {kind}. The audit log records that you skipped the review.
              </span>
            </span>
          </label>
        ) : null}
      </div>
    </Dialog>
  );
}
